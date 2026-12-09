(function (root) {
  const memberFields = [
    'nama_lengkap',
    'no_telepon',
    'tanggal_lahir',
    'tempat_lahir',
    'jenis_kelamin',
    'email',
    'password',
    'alamat',
  ];
  const headerAliases = {
    'nama lengkap': 'nama_lengkap',
    nama: 'nama_lengkap',
    'nomor telepon': 'no_telepon',
    telepon: 'no_telepon',
    'tanggal lahir': 'tanggal_lahir',
    'tempat lahir': 'tempat_lahir',
    'jenis kelamin': 'jenis_kelamin',
  };

  function csvError(rowNumber, error) {
    return Object.assign(new Error(error), { rowNumber });
  }

  function readCsvRecords(text) {
    const source = String(text || '').replace(/^\uFEFF/, '');
    const records = [];
    let cells = [];
    let value = '';
    let quoted = false;
    let afterQuote = false;
    let rowNumber = 1;
    let recordStart = 1;

    function pushRecord() {
      cells.push(value);
      if (cells.some((cell) => cell.trim())) records.push({ rowNumber: recordStart, cells });
      cells = [];
      value = '';
      afterQuote = false;
      recordStart = rowNumber + 1;
    }

    for (let index = 0; index < source.length; index += 1) {
      const character = source[index];
      const isLineBreak = character === '\n' || character === '\r';
      const lineBreakLength = character === '\r' && source[index + 1] === '\n' ? 2 : 1;

      if (quoted) {
        if (character === '"' && source[index + 1] === '"') {
          value += '"';
          index += 1;
        } else if (character === '"') {
          quoted = false;
          afterQuote = true;
        } else if (isLineBreak) {
          value += '\n';
          rowNumber += 1;
          if (lineBreakLength === 2) index += 1;
        } else {
          value += character;
        }
        continue;
      }

      if (afterQuote) {
        if (character === ',') {
          cells.push(value);
          value = '';
          afterQuote = false;
        } else if (isLineBreak) {
          pushRecord();
          rowNumber += 1;
          if (lineBreakLength === 2) index += 1;
          recordStart = rowNumber;
        } else if (!/\s/.test(character)) {
          throw csvError(recordStart, 'Terdapat karakter setelah tanda kutip penutup.');
        }
        continue;
      }

      if (character === '"' && !value.trim()) {
        value = '';
        quoted = true;
      } else if (character === ',') {
        cells.push(value);
        value = '';
      } else if (isLineBreak) {
        pushRecord();
        rowNumber += 1;
        if (lineBreakLength === 2) index += 1;
        recordStart = rowNumber;
      } else if (character === '"') {
        throw csvError(recordStart, 'Tanda kutip CSV tidak berpasangan.');
      } else {
        value += character;
      }
    }

    if (quoted) throw csvError(recordStart, 'Tanda kutip CSV belum ditutup.');
    if (cells.length || value.trim() || afterQuote) pushRecord();
    return records;
  }

  function normalizeHeader(header) {
    const cleaned = String(header || '').replace(/^\uFEFF/, '').trim().toLowerCase();
    const canonical = headerAliases[cleaned] || cleaned.replace(/[.\s]+/g, '_');
    return memberFields.includes(canonical) ? canonical : '';
  }

  function isValidBirthDate(value) {
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return false;
    const [, year, month, day] = match;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return date.getUTCFullYear() === Number(year)
      && date.getUTCMonth() === Number(month) - 1
      && date.getUTCDate() === Number(day);
  }

  function parseMemberCsv(text) {
    let records;
    try {
      records = readCsvRecords(text);
    } catch (error) {
      return { rows: [], errors: [{ rowNumber: error.rowNumber || 1, error: error.message }] };
    }

    if (!records.length) return { rows: [], errors: [{ rowNumber: 1, error: 'File CSV kosong.' }] };
    const headers = records[0].cells.map(normalizeHeader);
    const duplicate = headers.find((header, index) => header && headers.indexOf(header) !== index);
    const missing = ['nama_lengkap', 'no_telepon', 'tanggal_lahir'].filter((field) => !headers.includes(field));
    if (duplicate) {
      return { rows: [], errors: [{ rowNumber: 1, error: `Kolom ${duplicate} muncul lebih dari sekali.` }] };
    }
    if (missing.length) {
      return {
        rows: [],
        errors: [{ rowNumber: 1, error: `Kolom CSV wajib: ${missing.join(', ')}.` }],
      };
    }

    const rows = [];
    const errors = [];
    records.slice(1).forEach(({ rowNumber, cells }) => {
      if (cells.length > headers.length && cells.slice(headers.length).some((cell) => cell.trim())) {
        errors.push({ rowNumber, error: 'Jumlah kolom pada baris ini tidak sesuai dengan header CSV.' });
        return;
      }

      const values = Object.fromEntries(memberFields.map((field) => [field, '']));
      headers.forEach((field, index) => {
        if (field) {
          const value = String(cells[index] || '');
          values[field] = field === 'password' ? value : value.trim();
        }
      });
      values.email = values.email.toLowerCase();

      const rowErrors = [];
      if (!values.nama_lengkap || !values.no_telepon || !values.tanggal_lahir) {
        rowErrors.push('Nama, telepon, dan tanggal lahir wajib diisi.');
      }
      if (Boolean(values.email) !== Boolean(values.password)) {
        rowErrors.push('Email dan password harus diisi bersama.');
      }
      if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
        rowErrors.push('Format email tidak valid.');
      }
      if (values.password && values.password.length < 6) {
        rowErrors.push('Password minimal 6 karakter.');
      }
      if (values.tanggal_lahir && !isValidBirthDate(values.tanggal_lahir)) {
        rowErrors.push('Tanggal lahir harus memakai format YYYY-MM-DD yang valid.');
      }
      if (values.jenis_kelamin && !['L', 'P'].includes(values.jenis_kelamin.toUpperCase())) {
        rowErrors.push('Jenis kelamin hanya boleh L atau P.');
      }

      if (rowErrors.length) {
        errors.push({ rowNumber, error: rowErrors.join(' ') });
        return;
      }

      values.jenis_kelamin = values.jenis_kelamin.toUpperCase();
      rows.push({ rowNumber, ...values });
    });

    return { rows, errors };
  }

  const api = { parseMemberCsv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MaxGymMemberImport = api;
})(typeof globalThis === 'undefined' ? this : globalThis);
