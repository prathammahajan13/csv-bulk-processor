const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const _ = require('lodash');

class ErrorHandler extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    this.errors = new Map();
    this.rollbackData = new Map();
    this.recoveryStrategies = new Map();
  }

  async handleError(error, context = {}) {
    if (!this.config.enabled) return;

    const errorRecord = {
      id: this._generateErrorId(),
      timestamp: Date.now(),
      error: {
        message: error.message,
        stack: error.stack,
        name: error.name
      },
      context,
      severity: this._determineSeverity(error),
      resolved: false
    };

    this.errors.set(errorRecord.id, errorRecord);

    // Emit error event
    this.emit('error-occurred', errorRecord);

    // Apply error handling strategy
    await this._applyErrorStrategy(errorRecord);

    return errorRecord;
  }

  async _applyErrorStrategy(errorRecord) {
    const strategy = this._getErrorStrategy(errorRecord);
    
    switch (strategy) {
      case 'retry':
        await this._retryOperation(errorRecord);
        break;
      case 'skip':
        await this._skipRecord(errorRecord);
        break;
      case 'rollback':
        await this._rollbackOperation(errorRecord);
        break;
      case 'recover':
        await this._recoverOperation(errorRecord);
        break;
      default:
        await this._logError(errorRecord);
    }
  }

  _getErrorStrategy(errorRecord) {
    const error = errorRecord.error;
    
    // Retry for temporary errors
    if (error.name === 'TimeoutError' || error.message.includes('timeout')) {
      return 'retry';
    }
    
    // Skip for validation errors
    if (error.name === 'ValidationError' || error.message.includes('validation')) {
      return 'skip';
    }
    
    // Rollback for critical errors
    if (error.name === 'CriticalError' || error.message.includes('critical')) {
      return 'rollback';
    }
    
    // Default to log
    return 'log';
  }

  async _retryOperation(errorRecord, maxRetries = 3) {
    if (errorRecord.retryCount >= maxRetries) {
      errorRecord.resolved = true;
      errorRecord.resolution = 'max-retries-exceeded';
      return;
    }

    errorRecord.retryCount = (errorRecord.retryCount || 0) + 1;
    errorRecord.lastRetry = Date.now();

    this.emit('retry-attempt', errorRecord);
  }

  async _skipRecord(errorRecord) {
    errorRecord.resolved = true;
    errorRecord.resolution = 'skipped';
    
    this.emit('record-skipped', errorRecord);
  }

  async _rollbackOperation(errorRecord) {
    const sessionId = errorRecord.context.sessionId;
    if (sessionId) {
      await this.rollback(sessionId);
    }
    
    errorRecord.resolved = true;
    errorRecord.resolution = 'rolled-back';
    
    this.emit('operation-rolled-back', errorRecord);
  }

  async _recoverOperation(errorRecord) {
    const recoveryStrategy = this.recoveryStrategies.get(errorRecord.error.name);
    if (recoveryStrategy) {
      try {
        await recoveryStrategy(errorRecord);
        errorRecord.resolved = true;
        errorRecord.resolution = 'recovered';
        this.emit('operation-recovered', errorRecord);
      } catch (recoveryError) {
        errorRecord.recoveryError = recoveryError;
        this.emit('recovery-failed', errorRecord);
      }
    }
  }

  async _logError(errorRecord) {
    errorRecord.resolved = true;
    errorRecord.resolution = 'logged';
    
    this.emit('error-logged', errorRecord);
  }

  _determineSeverity(error) {
    if (error.name === 'CriticalError') return 'critical';
    if (error.name === 'ValidationError') return 'warning';
    if (error.message.includes('timeout')) return 'warning';
    return 'error';
  }

  _generateErrorId() {
    return `error_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  async rollback(sessionId) {
    if (!this.config.rollback) return false;

    const rollbackData = this.rollbackData.get(sessionId);
    if (!rollbackData) {
      this.emit('rollback-failed', { sessionId, reason: 'no-rollback-data' });
      return false;
    }

    try {
      // Restore original state
      await this._restoreState(rollbackData);
      
      this.emit('rollback-successful', { sessionId, rollbackData });
      return true;
    } catch (error) {
      this.emit('rollback-failed', { sessionId, error });
      return false;
    }
  }

  async _restoreState(rollbackData) {
    // Implement state restoration logic
    // This would depend on the specific application context
    for (const [key, value] of Object.entries(rollbackData.state)) {
      // Restore each piece of state
      console.log(`Restoring state: ${key} = ${value}`);
    }
  }

  async createRollbackPoint(sessionId, state) {
    if (!this.config.rollback) return null;

    const rollbackPoint = {
      id: `rollback_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      sessionId,
      timestamp: Date.now(),
      state: _.cloneDeep(state)
    };

    this.rollbackData.set(sessionId, rollbackPoint);
    return rollbackPoint;
  }

  async addRecoveryStrategy(errorName, strategy) {
    this.recoveryStrategies.set(errorName, strategy);
  }

  async getError(errorId) {
    return this.errors.get(errorId);
  }

  async getAllErrors() {
    return Array.from(this.errors.values());
  }

  async getErrorsBySession(sessionId) {
    return Array.from(this.errors.values())
      .filter(error => error.context.sessionId === sessionId);
  }

  async getUnresolvedErrors() {
    return Array.from(this.errors.values())
      .filter(error => !error.resolved);
  }

  async resolveError(errorId, resolution) {
    const error = this.errors.get(errorId);
    if (error) {
      error.resolved = true;
      error.resolution = resolution;
      error.resolvedAt = Date.now();
      
      this.emit('error-resolved', error);
    }
  }

  async clearErrors(sessionId = null) {
    if (sessionId) {
      // Clear errors for specific session
      for (const [id, error] of this.errors) {
        if (error.context.sessionId === sessionId) {
          this.errors.delete(id);
        }
      }
    } else {
      // Clear all errors
      this.errors.clear();
    }
  }

  async saveErrorsToFile(filePath, sessionId = null) {
    try {
      const errors = sessionId ? 
        await this.getErrorsBySession(sessionId) : 
        await this.getAllErrors();
      
      const data = JSON.stringify(errors, null, 2);
      fs.writeFileSync(filePath, data);
      return true;
    } catch (error) {
      this.emit('error', error);
      return false;
    }
  }

  async loadErrorsFromFile(filePath) {
    try {
      const data = fs.readFileSync(filePath, 'utf8');
      const errors = JSON.parse(data);
      
      errors.forEach(error => {
        this.errors.set(error.id, error);
      });
      
      return errors;
    } catch (error) {
      this.emit('error', error);
      return null;
    }
  }

  // Error analysis methods
  getErrorSummary() {
    const errors = Array.from(this.errors.values());
    
    return {
      total: errors.length,
      resolved: errors.filter(e => e.resolved).length,
      unresolved: errors.filter(e => !e.resolved).length,
      bySeverity: {
        critical: errors.filter(e => e.severity === 'critical').length,
        error: errors.filter(e => e.severity === 'error').length,
        warning: errors.filter(e => e.severity === 'warning').length
      },
      byType: this._groupErrorsByType(errors)
    };
  }

  _groupErrorsByType(errors) {
    const types = {};
    errors.forEach(error => {
      const type = error.error.name || 'Unknown';
      types[type] = (types[type] || 0) + 1;
    });
    return types;
  }

  getErrorTrends(timeWindow = 3600000) { // 1 hour default
    const now = Date.now();
    const errors = Array.from(this.errors.values())
      .filter(error => now - error.timestamp < timeWindow);
    
    return {
      timeWindow,
      errorCount: errors.length,
      errorRate: errors.length / (timeWindow / 1000), // errors per second
      mostCommonError: this._getMostCommonError(errors),
      errorDistribution: this._getErrorDistribution(errors)
    };
  }

  _getMostCommonError(errors) {
    const types = {};
    errors.forEach(error => {
      const type = error.error.name || 'Unknown';
      types[type] = (types[type] || 0) + 1;
    });
    
    return Object.entries(types)
      .sort(([,a], [,b]) => b - a)[0] || ['None', 0];
  }

  _getErrorDistribution(errors) {
    const distribution = {};
    errors.forEach(error => {
      const hour = new Date(error.timestamp).getHours();
      distribution[hour] = (distribution[hour] || 0) + 1;
    });
    return distribution;
  }
}

module.exports = ErrorHandler;
