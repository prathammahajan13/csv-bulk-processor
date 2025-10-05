const StreamValues = require('stream-json/streamers/StreamValues');
const { Transform } = require('stream');

class JSONProcessor {
  constructor(config) {
    this.config = config;
  }

  createParser() {
    if (this.config.streaming) {
      return StreamValues.withParser();
    }
    
    return new Transform({
      objectMode: true,
      transform(chunk, encoding, callback) {
        // For non-streaming JSON, we'll handle this in processFile
        callback();
      }
    });
  }

  async processFile(filePath) {
    try {
      const fs = require('fs');
      const fileContent = fs.readFileSync(filePath, 'utf8');
      
      let data;
      try {
        data = JSON.parse(fileContent);
      } catch (parseError) {
        throw new Error(`Invalid JSON format: ${parseError.message}`);
      }

      const results = {
        recordsProcessed: 0,
        errors: [],
        data: []
      };

      // Handle different JSON structures
      if (Array.isArray(data)) {
        results.data = data;
        results.recordsProcessed = data.length;
      } else if (typeof data === 'object' && data !== null) {
        // Single object - wrap in array
        results.data = [data];
        results.recordsProcessed = 1;
      } else {
        throw new Error('JSON data must be an object or array');
      }

      // Validate JSON structure if enabled
      if (this.config.validation) {
        const validationResult = this.validateFormat(results.data);
        if (!validationResult.valid) {
          results.errors.push(...validationResult.errors);
        }
      }

      return results;

    } catch (error) {
      throw new Error(`JSON processing error: ${error.message}`);
    }
  }

  processChunk(chunk) {
    return this._transformChunk(chunk);
  }

  _transformChunk(chunk) {
    const transformed = {};
    
    for (const [key, value] of Object.entries(chunk)) {
      // Handle JSON-specific transformations
      if (value === null) {
        transformed[key] = null;
      }
      // Convert date strings to Date objects
      else if (typeof value === 'string' && this._isDateString(value)) {
        transformed[key] = new Date(value);
      }
      // Handle nested objects
      else if (typeof value === 'object' && !Array.isArray(value)) {
        transformed[key] = this._transformChunk(value);
      }
      // Handle arrays
      else if (Array.isArray(value)) {
        transformed[key] = value.map(item => 
          typeof item === 'object' ? this._transformChunk(item) : item
        );
      }
      else {
        transformed[key] = value;
      }
    }
    
    return transformed;
  }

  _isDateString(value) {
    // Check for ISO date strings
    const isoDateRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z?$/;
    return isoDateRegex.test(value);
  }

  validateFormat(data) {
    const errors = [];
    
    if (!Array.isArray(data)) {
      errors.push('JSON data must be an array of objects');
      return { valid: false, errors };
    }
    
    if (data.length === 0) {
      errors.push('JSON data cannot be empty');
      return { valid: false, errors };
    }
    
    // Check for consistent structure
    const firstRecord = data[0];
    if (typeof firstRecord !== 'object' || firstRecord === null) {
      errors.push('JSON records must be objects');
      return { valid: false, errors };
    }
    
    // Validate each record
    for (let i = 0; i < data.length; i++) {
      const record = data[i];
      
      if (typeof record !== 'object' || record === null) {
        errors.push(`Record ${i} is not an object`);
        continue;
      }
      
      // Check for circular references
      try {
        JSON.stringify(record);
      } catch (error) {
        errors.push(`Record ${i} contains circular reference`);
      }
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }

  getFormatInfo() {
    return {
      name: 'JSON',
      extensions: ['.json'],
      mimeTypes: ['application/json'],
      pretty: this.config.pretty !== false,
      validation: this.config.validation !== false,
      streaming: this.config.streaming !== false
    };
  }
}

module.exports = JSONProcessor;
