const csv = require('csv-parser');
const fs = require('fs');
const { Transform } = require('stream');

class CSVProcessor {
  constructor(config) {
    this.config = config;
  }

  async processFile(filePath, options = {}) {
    const fs = require('fs');
    const csv = require('csv-parser');
    
    return new Promise((resolve, reject) => {
      const results = {
        recordsProcessed: 0,
        errors: [],
        data: []
      };

      fs.createReadStream(filePath)
        .pipe(csv({
          separator: this.config.delimiter || ',',
          mapHeaders: ({ header }) => header.trim(),
          skipEmptyLines: true,
          skipLinesWithError: true
        }))
        .on('data', (data) => {
          const processedChunk = this.processChunk(data);
          if (processedChunk) {
            results.data.push(processedChunk);
            results.recordsProcessed++;
            
            // Emit progress event if callback provided
            if (options.onProgress) {
              options.onProgress({
                recordsProcessed: results.recordsProcessed,
                batchSize: 1
              });
            }
          }
        })
        .on('end', () => {
          resolve(results);
        })
        .on('error', (error) => {
          results.errors.push({
            error: error.message,
            timestamp: new Date()
          });
          reject(error);
        });
    });
  }

  createParser() {
    return csv({
      separator: this.config.delimiter || ',',
      mapHeaders: ({ header }) => header.trim(),
      skipEmptyLines: true,
      skipLinesWithError: true
    });
  }

  processChunk(chunk) {
    // Clean and validate chunk
    const cleanedChunk = this._cleanChunk(chunk);
    
    // Apply format-specific transformations
    return this._transformChunk(cleanedChunk);
  }

  _cleanChunk(chunk) {
    const cleaned = {};
    
    for (const [key, value] of Object.entries(chunk)) {
      // Clean field names
      const cleanKey = key.trim().replace(/[^\w\s]/gi, '');
      
      // Clean values
      let cleanValue = value;
      if (typeof value === 'string') {
        cleanValue = value.trim();
        if (cleanValue === '') {
          cleanValue = null;
        }
      }
      
      cleaned[cleanKey] = cleanValue;
    }
    
    return cleaned;
  }

  _transformChunk(chunk) {
    // Apply CSV-specific transformations
    const transformed = {};
    
    for (const [key, value] of Object.entries(chunk)) {
      // Convert numeric strings to numbers
      if (typeof value === 'string' && !isNaN(value) && value !== '') {
        if (value.includes('.')) {
          transformed[key] = parseFloat(value);
        } else {
          transformed[key] = parseInt(value);
        }
      }
      // Convert boolean strings
      else if (typeof value === 'string') {
        if (value.toLowerCase() === 'true') {
          transformed[key] = true;
        } else if (value.toLowerCase() === 'false') {
          transformed[key] = false;
        } else {
          transformed[key] = value;
        }
      }
      else {
        transformed[key] = value;
      }
    }
    
    return transformed;
  }

  validateFormat(data) {
    const errors = [];
    
    if (!Array.isArray(data)) {
      errors.push('CSV data must be an array of objects');
      return { valid: false, errors };
    }
    
    if (data.length === 0) {
      errors.push('CSV data cannot be empty');
      return { valid: false, errors };
    }
    
    // Check for consistent field structure
    const firstRecord = data[0];
    const expectedFields = Object.keys(firstRecord);
    
    for (let i = 1; i < data.length; i++) {
      const record = data[i];
      const recordFields = Object.keys(record);
      
      if (recordFields.length !== expectedFields.length) {
        errors.push(`Record ${i} has different field count than expected`);
      }
      
      for (const field of expectedFields) {
        if (!recordFields.includes(field)) {
          errors.push(`Record ${i} missing field: ${field}`);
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
      name: 'CSV',
      extensions: ['.csv'],
      mimeTypes: ['text/csv', 'application/csv'],
      delimiter: this.config.delimiter || ',',
      headers: this.config.headers !== false,
      encoding: this.config.encoding || 'utf8'
    };
  }
}

module.exports = CSVProcessor;
