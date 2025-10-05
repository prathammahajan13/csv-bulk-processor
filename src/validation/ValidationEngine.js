const EventEmitter = require('events');
const Joi = require('joi');
const _ = require('lodash');

class ValidationEngine extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    this.schemas = new Map();
    this.validationRules = new Map();
  }

  async validate(data, schema) {
    if (!this.config.enabled) {
      return { valid: true, data };
    }

    const results = {
      valid: true,
      errors: [],
      warnings: [],
      data: data
    };

    try {
      // Schema validation
      if (this.config.schema && schema) {
        const schemaResult = await this._validateSchema(data, schema);
        if (!schemaResult.valid) {
          results.valid = false;
          results.errors.push(...schemaResult.errors);
        }
      }

      // Format validation
      if (this.config.format) {
        const formatResult = await this._validateFormat(data);
        if (!formatResult.valid) {
          results.valid = false;
          results.errors.push(...formatResult.errors);
        }
      }

      // Business validation
      if (this.config.business) {
        const businessResult = await this._validateBusiness(data);
        if (!businessResult.valid) {
          results.valid = false;
          results.errors.push(...businessResult.errors);
        }
      }

      // Emit validation events
      if (!results.valid) {
        this.emit('validation-error', results.errors);
      }

      return results;

    } catch (error) {
      this.emit('validation-error', [error]);
      return {
        valid: false,
        errors: [error.message],
        data: data
      };
    }
  }

  async _validateSchema(data, schema) {
    const result = {
      valid: true,
      errors: []
    };

    try {
      if (Array.isArray(data)) {
        for (let i = 0; i < data.length; i++) {
          const itemResult = schema.validate(data[i]);
          if (itemResult.error) {
            result.valid = false;
            result.errors.push({
              record: i,
              field: itemResult.error.details[0].path.join('.'),
              message: itemResult.error.message
            });
          }
        }
      } else {
        const validationResult = schema.validate(data);
        if (validationResult.error) {
          result.valid = false;
          result.errors.push({
            field: validationResult.error.details[0].path.join('.'),
            message: validationResult.error.message
            });
        }
      }
    } catch (error) {
      result.valid = false;
      result.errors.push({
        message: `Schema validation error: ${error.message}`
      });
    }

    return result;
  }

  async _validateFormat(data) {
    const result = {
      valid: true,
      errors: []
    };

    try {
      if (Array.isArray(data)) {
        for (let i = 0; i < data.length; i++) {
          const item = data[i];
          const formatErrors = this._validateItemFormat(item, i);
          if (formatErrors.length > 0) {
            result.valid = false;
            result.errors.push(...formatErrors);
          }
        }
      } else {
        const formatErrors = this._validateItemFormat(data, 0);
        if (formatErrors.length > 0) {
          result.valid = false;
          result.errors.push(...formatErrors);
        }
      }
    } catch (error) {
      result.valid = false;
      result.errors.push({
        message: `Format validation error: ${error.message}`
      });
    }

    return result;
  }

  _validateItemFormat(item, index) {
    const errors = [];

    if (typeof item !== 'object' || item === null) {
      errors.push({
        record: index,
        field: 'root',
        message: 'Data must be an object'
      });
      return errors;
    }

    // Validate common data types
    for (const [key, value] of Object.entries(item)) {
      if (value === null || value === undefined) {
        continue; // Allow null/undefined values
      }

      // Email validation
      if (key.toLowerCase().includes('email') && typeof value === 'string') {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(value)) {
          errors.push({
            record: index,
            field: key,
            message: 'Invalid email format'
          });
        }
      }

      // Phone validation
      if (key.toLowerCase().includes('phone') && typeof value === 'string') {
        const phoneRegex = /^[\+]?[1-9][\d]{0,15}$/;
        if (!phoneRegex.test(value.replace(/[\s\-\(\)]/g, ''))) {
          errors.push({
            record: index,
            field: key,
            message: 'Invalid phone format'
          });
        }
      }

      // Date validation
      if (key.toLowerCase().includes('date') && typeof value === 'string') {
        const date = new Date(value);
        if (isNaN(date.getTime())) {
          errors.push({
            record: index,
            field: key,
            message: 'Invalid date format'
          });
        }
      }

      // URL validation
      if (key.toLowerCase().includes('url') && typeof value === 'string') {
        try {
          new URL(value);
        } catch {
          errors.push({
            record: index,
            field: key,
            message: 'Invalid URL format'
          });
        }
      }
    }

    return errors;
  }

  async _validateBusiness(data) {
    const result = {
      valid: true,
      errors: []
    };

    try {
      // Apply business rules
      for (const [ruleName, rule] of this.validationRules) {
        const ruleResult = await rule(data);
        if (!ruleResult.valid) {
          result.valid = false;
          result.errors.push(...ruleResult.errors);
        }
      }
    } catch (error) {
      result.valid = false;
      result.errors.push({
        message: `Business validation error: ${error.message}`
      });
    }

    return result;
  }

  // Schema management
  addSchema(name, schema) {
    this.schemas.set(name, schema);
  }

  getSchema(name) {
    return this.schemas.get(name);
  }

  removeSchema(name) {
    this.schemas.delete(name);
  }

  // Validation rules management
  addValidationRule(name, rule) {
    this.validationRules.set(name, rule);
  }

  getValidationRule(name) {
    return this.validationRules.get(name);
  }

  removeValidationRule(name) {
    this.validationRules.delete(name);
  }

  // Utility methods
  createSchemaFromData(data) {
    if (!Array.isArray(data) || data.length === 0) {
      return null;
    }

    const sample = data[0];
    const schemaFields = {};

    for (const [key, value] of Object.entries(sample)) {
      if (typeof value === 'string') {
        schemaFields[key] = Joi.string().allow('', null);
      } else if (typeof value === 'number') {
        schemaFields[key] = Joi.number().allow(null);
      } else if (typeof value === 'boolean') {
        schemaFields[key] = Joi.boolean().allow(null);
      } else if (value instanceof Date) {
        schemaFields[key] = Joi.date().allow(null);
      } else {
        schemaFields[key] = Joi.any().allow(null);
      }
    }

    return Joi.object(schemaFields);
  }

  getValidationSummary(results) {
    return {
      totalRecords: results.length,
      validRecords: results.filter(r => r.valid).length,
      invalidRecords: results.filter(r => !r.valid).length,
      errorCount: results.reduce((sum, r) => sum + (r.errors ? r.errors.length : 0), 0)
    };
  }
}

module.exports = ValidationEngine;
