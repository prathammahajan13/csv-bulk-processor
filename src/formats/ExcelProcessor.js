const XLSX = require('xlsx');
const { Transform } = require('stream');

class ExcelProcessor {
  constructor(config) {
    this.config = config;
  }

  createParser() {
    return new Transform({
      objectMode: true,
      transform(chunk, encoding, callback) {
        // Excel files are processed differently - we'll handle this in processFile
        callback();
      }
    });
  }

  async processFile(filePath) {
    try {
      const workbook = XLSX.readFile(filePath);
      const results = {
        recordsProcessed: 0,
        errors: [],
        data: []
      };

      // Process each sheet
      for (const sheetName of workbook.SheetNames) {
        const worksheet = workbook.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json(worksheet, {
          header: 1,
          defval: null
        });

        if (jsonData.length === 0) continue;

        // Convert to objects using first row as headers
        const headers = jsonData[0];
        const data = jsonData.slice(1).map(row => {
          const obj = {};
          headers.forEach((header, index) => {
            if (header) {
              obj[header] = row[index] || null;
            }
          });
          return obj;
        });

        results.data.push(...data);
        results.recordsProcessed += data.length;
      }

      return results;

    } catch (error) {
      throw new Error(`Excel processing error: ${error.message}`);
    }
  }

  processChunk(chunk) {
    // Excel chunks are processed differently
    return this._transformChunk(chunk);
  }

  _transformChunk(chunk) {
    const transformed = {};
    
    for (const [key, value] of Object.entries(chunk)) {
      // Handle Excel-specific data types
      if (value instanceof Date) {
        transformed[key] = value.toISOString();
      }
      // Convert Excel numbers
      else if (typeof value === 'number') {
        // Check if it's a date serial number
        if (this._isExcelDateSerial(value)) {
          transformed[key] = this._excelSerialToDate(value);
        } else {
          transformed[key] = value;
        }
      }
      // Handle Excel formulas
      else if (typeof value === 'string' && value.startsWith('=')) {
        if (this.config.formulas) {
          transformed[key] = value; // Keep formula
        } else {
          transformed[key] = null; // Remove formula
        }
      }
      else {
        transformed[key] = value;
      }
    }
    
    return transformed;
  }

  _isExcelDateSerial(value) {
    // Excel date serial numbers are typically between 1 and 2958465
    return typeof value === 'number' && value > 1 && value < 2958466;
  }

  _excelSerialToDate(serial) {
    // Convert Excel serial date to JavaScript Date
    const excelEpoch = new Date(1900, 0, 1);
    const date = new Date(excelEpoch.getTime() + (serial - 2) * 24 * 60 * 60 * 1000);
    return date.toISOString();
  }

  validateFormat(data) {
    const errors = [];
    
    if (!Array.isArray(data)) {
      errors.push('Excel data must be an array of objects');
      return { valid: false, errors };
    }
    
    if (data.length === 0) {
      errors.push('Excel data cannot be empty');
      return { valid: false, errors };
    }
    
    // Check for Excel-specific issues
    for (let i = 0; i < data.length; i++) {
      const record = data[i];
      
      for (const [key, value] of Object.entries(record)) {
        // Check for Excel error values
        if (typeof value === 'string' && value.startsWith('#')) {
          errors.push(`Record ${i}, field ${key}: Excel error value ${value}`);
        }
      }
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }

  getFormatInfo() {
    return {
      name: 'Excel',
      extensions: ['.xlsx', '.xls'],
      mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'],
      sheets: this.config.sheets !== false,
      formulas: this.config.formulas !== false,
      formatting: this.config.formatting !== false
    };
  }
}

module.exports = ExcelProcessor;
