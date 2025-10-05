const EventEmitter = require('events');
const _ = require('lodash');
const moment = require('moment');

class DataTransformer extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    this.transformations = new Map();
    this.mappings = new Map();
  }

  async transform(data, mapping) {
    if (!this.config.enabled) {
      return data;
    }

    try {
      let transformedData = data;

      // Apply data cleaning
      if (this.config.cleaning) {
        transformedData = await this._cleanData(transformedData);
      }

      // Apply data mapping
      if (this.config.mapping && mapping) {
        transformedData = await this._mapData(transformedData, mapping);
      }

      // Apply data conversion
      if (this.config.conversion) {
        transformedData = await this._convertData(transformedData);
      }

      return transformedData;

    } catch (error) {
      this.emit('transformation-error', error);
      throw error;
    }
  }

  async _cleanData(data) {
    if (Array.isArray(data)) {
      return data.map(item => this._cleanItem(item));
    }
    return this._cleanItem(data);
  }

  _cleanItem(item) {
    if (typeof item !== 'object' || item === null) {
      return item;
    }

    const cleaned = {};

    for (const [key, value] of Object.entries(item)) {
      // Trim strings
      if (typeof value === 'string') {
        cleaned[key] = value.trim();
        
        // Remove extra whitespace
        cleaned[key] = cleaned[key].replace(/\s+/g, ' ');
        
        // Convert empty strings to null
        if (cleaned[key] === '') {
          cleaned[key] = null;
        }
      }
      // Clean numbers
      else if (typeof value === 'number') {
        // Round to 2 decimal places for currency
        if (key.toLowerCase().includes('price') || key.toLowerCase().includes('amount')) {
          cleaned[key] = Math.round(value * 100) / 100;
        } else {
          cleaned[key] = value;
        }
      }
      // Clean dates
      else if (value instanceof Date) {
        cleaned[key] = moment(value).utc().format('YYYY-MM-DD HH:mm:ss');
      }
      else {
        cleaned[key] = value;
      }
    }

    return cleaned;
  }

  async _mapData(data, mapping) {
    if (Array.isArray(data)) {
      return data.map(item => this._mapItem(item, mapping));
    }
    return this._mapItem(data, mapping);
  }

  _mapItem(item, mapping) {
    const mapped = {};

    for (const [sourceField, targetField] of Object.entries(mapping)) {
      if (_.has(item, sourceField)) {
        const value = _.get(item, sourceField);
        
        // Apply field transformation if specified
        if (typeof targetField === 'object' && targetField.transform) {
          mapped[targetField.name] = this._applyFieldTransform(value, targetField.transform);
        } else if (typeof targetField === 'string') {
          mapped[targetField] = value;
        } else {
          mapped[sourceField] = value;
        }
      }
    }

    return mapped;
  }

  _applyFieldTransform(value, transform) {
    switch (transform.type) {
      case 'uppercase':
        return typeof value === 'string' ? value.toUpperCase() : value;
      
      case 'lowercase':
        return typeof value === 'string' ? value.toLowerCase() : value;
      
      case 'capitalize':
        return typeof value === 'string' ? 
          value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : value;
      
      case 'date':
        return moment(value).format(transform.format || 'YYYY-MM-DD');
      
      case 'number':
        return parseFloat(value) || 0;
      
      case 'integer':
        return parseInt(value) || 0;
      
      case 'boolean':
        return Boolean(value);
      
      case 'custom':
        return transform.function ? transform.function(value) : value;
      
      default:
        return value;
    }
  }

  async _convertData(data) {
    if (Array.isArray(data)) {
      return data.map(item => this._convertItem(item));
    }
    return this._convertItem(data);
  }

  _convertItem(item) {
    if (typeof item !== 'object' || item === null) {
      return item;
    }

    const converted = {};

    for (const [key, value] of Object.entries(item)) {
      // Convert date strings first
      if (typeof value === 'string' && this._isDateString(value)) {
        const date = moment(value);
        converted[key] = date.isValid() ? date.toDate() : value;
      }
      // Convert string numbers to numbers
      else if (typeof value === 'string' && !isNaN(value) && value !== '') {
        if (value.includes('.')) {
          converted[key] = parseFloat(value);
        } else {
          converted[key] = parseInt(value);
        }
      }
      // Convert string booleans
      else if (typeof value === 'string') {
        if (value.toLowerCase() === 'true') {
          converted[key] = true;
        } else if (value.toLowerCase() === 'false') {
          converted[key] = false;
        } else {
          converted[key] = value;
        }
      }
      else {
        converted[key] = value;
      }
    }

    return converted;
  }

  _isDateString(value) {
    if (typeof value !== 'string') return false;
    
    const dateFormats = [
      /^\d{4}-\d{2}-\d{2}$/,
      /^\d{2}\/\d{2}\/\d{4}$/,
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
      /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/,
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z?$/
    ];

    return dateFormats.some(format => format.test(value));
  }

  // Transformation management
  addTransformation(name, transformation) {
    this.transformations.set(name, transformation);
  }

  getTransformation(name) {
    return this.transformations.get(name);
  }

  removeTransformation(name) {
    this.transformations.delete(name);
  }

  // Mapping management
  addMapping(name, mapping) {
    this.mappings.set(name, mapping);
  }

  getMapping(name) {
    return this.mappings.get(name);
  }

  removeMapping(name) {
    this.mappings.delete(name);
  }

  // Utility methods
  createMappingFromSchema(sourceSchema, targetSchema) {
    const mapping = {};
    
    if (!sourceSchema || !targetSchema) {
      return mapping;
    }
    
    for (const [sourceField, sourceType] of Object.entries(sourceSchema)) {
      // Find matching field in target schema by name similarity
      const targetField = Object.keys(targetSchema).find(field => {
        const sourceLower = sourceField.toLowerCase();
        const targetLower = field.toLowerCase();
        
        // Exact match
        if (sourceLower === targetLower) return true;
        
        // Check if target field contains source field
        if (targetLower.includes(sourceLower)) return true;
        
        // Check if source field is part of target field
        if (sourceLower.includes(targetLower)) return true;
        
        return false;
      });
      
      if (targetField) {
        mapping[sourceField] = targetField;
      }
    }
    
    return mapping;
  }

  validateMapping(mapping, sourceData) {
    const errors = [];
    
    for (const [sourceField, targetField] of Object.entries(mapping)) {
      if (!sourceData.some(item => _.has(item, sourceField))) {
        errors.push(`Source field '${sourceField}' not found in data`);
      }
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }

  getTransformationSummary(data, transformedData) {
    return {
      originalRecords: Array.isArray(data) ? data.length : 1,
      transformedRecords: Array.isArray(transformedData) ? transformedData.length : 1,
      fieldsTransformed: this._countTransformedFields(data, transformedData),
      transformationsApplied: this.transformations.size
    };
  }

  _countTransformedFields(original, transformed) {
    if (!Array.isArray(original) || !Array.isArray(transformed) || original.length === 0 || transformed.length === 0) {
      return 0;
    }

    const originalFields = new Set();
    const transformedFields = new Set();

    original.forEach(item => {
      if (item && typeof item === 'object') {
        Object.keys(item).forEach(field => originalFields.add(field));
      }
    });

    transformed.forEach(item => {
      if (item && typeof item === 'object') {
        Object.keys(item).forEach(field => transformedFields.add(field));
      }
    });

    // Count fields that are in transformed but not in original
    let newFields = 0;
    transformedFields.forEach(field => {
      if (!originalFields.has(field)) {
        newFields++;
      }
    });

    return newFields;
  }
}

module.exports = DataTransformer;
