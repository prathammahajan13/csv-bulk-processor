const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const winston = require('winston');
const _ = require('lodash');

const StreamProcessor = require('../processing/StreamProcessor');
const ValidationEngine = require('../validation/ValidationEngine');
const DataTransformer = require('../transformation/DataTransformer');
const ProgressTracker = require('../progress/ProgressTracker');
const ErrorHandler = require('../error/ErrorHandler');
const BatchManager = require('../batch/BatchManager');
const PerformanceMonitor = require('../performance/PerformanceMonitor');
const ProcessingAnalytics = require('../analytics/ProcessingAnalytics');

class BulkProcessor extends EventEmitter {
  constructor(config = {}) {
    super();
    
    this.config = this._mergeConfig(config);
    this.logger = this._createLogger();
    this.performanceMonitor = new PerformanceMonitor(this.config.performance);
    this.analytics = new ProcessingAnalytics();
    
    // Initialize components
    this.streamProcessor = new StreamProcessor(this.config.streaming);
    this.validationEngine = new ValidationEngine(this.config.validation);
    this.dataTransformer = new DataTransformer(this.config.transformation);
    this.progressTracker = new ProgressTracker(this.config.progress);
    this.errorHandler = new ErrorHandler(this.config.error);
    this.batchManager = new BatchManager(this.config.batch);
    
    this._setupEventHandlers();
    this._validateConfig();
  }

  _mergeConfig(userConfig) {
    const defaultConfig = {
      streaming: {
        enabled: true,
        chunkSize: 1000,
        memoryLimit: '100MB',
        backpressure: true
      },
      validation: {
        enabled: true,
        schema: true,
        business: true,
        format: true
      },
      transformation: {
        enabled: true,
        mapping: true,
        cleaning: true,
        conversion: true
      },
      progress: {
        enabled: true,
        tracking: true,
        resumable: true,
        checkpoints: true
      },
      error: {
        enabled: true,
        handling: true,
        rollback: true,
        recovery: true
      },
      batch: {
        enabled: true,
        size: 1000,
        optimization: true,
        scheduling: false
      },
      concurrent: {
        enabled: false,
        threads: 4,
        queue: true,
        loadBalancing: true
      },
      performance: {
        enabled: true,
        monitoring: true,
        optimization: true,
        analytics: true
      },
      formats: {
        csv: {
          delimiter: ',',
          encoding: 'utf8',
          headers: true
        },
        excel: {
          sheets: true,
          formulas: false,
          formatting: false
        },
        json: {
          pretty: true,
          validation: true,
          streaming: true
        }
      }
    };

    return _.merge({}, defaultConfig, userConfig);
  }

  _createLogger() {
    return winston.createLogger({
      level: 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.errors({ stack: true }),
        winston.format.json()
      ),
      transports: [
        new winston.transports.Console({
          format: winston.format.simple()
        })
      ]
    });
  }

  _setupEventHandlers() {
    this.streamProcessor.on('progress', (data) => {
      this.emit('progress', data);
    });

    this.streamProcessor.on('error', (error) => {
      this.emit('error', error);
    });

    this.validationEngine.on('validation-error', (error) => {
      this.emit('validation-error', error);
    });

    this.progressTracker.on('checkpoint', (checkpoint) => {
      this.emit('checkpoint', checkpoint);
    });
  }

  _validateConfig() {
    if (this.config.streaming.chunkSize <= 0) {
      throw new Error('Chunk size must be greater than 0');
    }

    if (this.config.batch.size <= 0) {
      throw new Error('Batch size must be greater than 0');
    }

    this.logger.info('BulkProcessor initialized with config', this.config);
  }

  async processFile(filePath, options = {}) {
    const startTime = Date.now();
    this.logger.info(`Starting file processing: ${filePath}`);

    try {
      // Validate file exists
      if (!fs.existsSync(filePath)) {
        throw new Error(`File not found: ${filePath}`);
      }

      // Get file format
      const format = this._detectFormat(filePath);
      this.logger.info(`Detected format: ${format}`);

      // Initialize processing session
      const sessionId = this._generateSessionId();
      await this.progressTracker.startSession(sessionId, filePath);

      // Start performance monitoring
      this.performanceMonitor.startMonitoring(sessionId);

      // Process file based on format
      let result;
      switch (format) {
        case 'csv':
          result = await this._processCSV(filePath, sessionId, options);
          break;
        case 'excel':
          result = await this._processExcel(filePath, sessionId, options);
          break;
        case 'json':
          result = await this._processJSON(filePath, sessionId, options);
          break;
        default:
          throw new Error(`Unsupported format: ${format}`);
      }

      // Complete processing
      const endTime = Date.now();
      const processingTime = endTime - startTime;

      await this.progressTracker.completeSession(sessionId);
      this.performanceMonitor.stopMonitoring(sessionId);

      // Generate analytics
      const analytics = await this.analytics.generateReport(sessionId, {
        processingTime,
        recordsProcessed: result.recordsProcessed,
        errors: result.errors,
        format
      });

      this.logger.info(`File processing completed in ${processingTime}ms`, {
        recordsProcessed: result.recordsProcessed,
        errors: result.errors.length,
        analytics
      });

      this.emit('complete', {
        sessionId,
        result,
        analytics,
        processingTime
      });

      return {
        sessionId,
        result,
        analytics,
        processingTime
      };

    } catch (error) {
      this.logger.error('File processing failed', error);
      this.emit('error', error);
      throw error;
    }
  }

  async _processCSV(filePath, sessionId, options) {
    const CSVProcessor = require('../formats/CSVProcessor');
    const processor = new CSVProcessor(this.config.formats.csv);
    
    // For small files, use direct processing instead of streaming
    const fs = require('fs');
    const stats = fs.statSync(filePath);
    if (stats.size < 1024 * 1024) { // Less than 1MB
      const result = await processor.processFile(filePath, {
        onProgress: (progress) => {
          this.emit('progress', {
            sessionId,
            recordsProcessed: progress.recordsProcessed,
            batchSize: progress.batchSize
          });
        }
      });
      
      // Apply validation if enabled
      if (this.config.validation.enabled && result.data) {
        const validationResult = await this.validationEngine.validate(result.data);
        if (!validationResult.valid) {
          result.errors.push(...validationResult.errors);
        }
      }
      
      return result;
    }
    
    return await this.streamProcessor.processFile(
      filePath,
      processor,
      sessionId,
      options
    );
  }

  async _processExcel(filePath, sessionId, options) {
    const ExcelProcessor = require('../formats/ExcelProcessor');
    const processor = new ExcelProcessor(this.config.formats.excel);
    
    return await this.streamProcessor.processFile(
      filePath,
      processor,
      sessionId,
      options
    );
  }

  async _processJSON(filePath, sessionId, options) {
    const JSONProcessor = require('../formats/JSONProcessor');
    const processor = new JSONProcessor(this.config.formats.json);
    
    // For small files, use direct processing instead of streaming
    const fs = require('fs');
    const stats = fs.statSync(filePath);
    if (stats.size < 1024 * 1024) { // Less than 1MB
      return await processor.processFile(filePath);
    }
    
    return await this.streamProcessor.processFile(
      filePath,
      processor,
      sessionId,
      options
    );
  }

  _detectFormat(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    const formatMap = {
      '.csv': 'csv',
      '.xlsx': 'excel',
      '.xls': 'excel',
      '.json': 'json'
    };
    
    return formatMap[ext] || 'csv';
  }

  _generateSessionId() {
    return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  // Public API methods
  async validateData(data, schema) {
    return await this.validationEngine.validate(data, schema);
  }

  async transformData(data, mapping) {
    return await this.dataTransformer.transform(data, mapping);
  }

  async createCheckpoint(sessionId) {
    return await this.progressTracker.createCheckpoint(sessionId);
  }

  async resumeFromCheckpoint(sessionId, checkpointId) {
    return await this.progressTracker.resumeFromCheckpoint(sessionId, checkpointId);
  }

  async getProgress(sessionId) {
    return await this.progressTracker.getProgress(sessionId);
  }

  async getAnalytics(sessionId) {
    return await this.analytics.getReport(sessionId);
  }

  async rollback(sessionId) {
    return await this.errorHandler.rollback(sessionId);
  }

  // Configuration methods
  updateConfig(newConfig) {
    this.config = this._mergeConfig(newConfig);
    this._validateConfig();
    this.logger.info('Configuration updated', this.config);
  }

  getConfig() {
    return _.cloneDeep(this.config);
  }

  // Utility methods
  getSupportedFormats() {
    return ['csv', 'excel', 'json'];
  }

  getMemoryUsage() {
    return this.performanceMonitor.getMemoryUsage();
  }

  getPerformanceMetrics() {
    return this.performanceMonitor.getMetrics();
  }
}

module.exports = BulkProcessor;
