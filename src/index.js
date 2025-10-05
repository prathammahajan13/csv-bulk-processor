const BulkProcessor = require('./core/BulkProcessor');

// Export main class
module.exports = BulkProcessor;

// Export individual components for advanced usage
module.exports.StreamProcessor = require('./processing/StreamProcessor');
module.exports.ValidationEngine = require('./validation/ValidationEngine');
module.exports.DataTransformer = require('./transformation/DataTransformer');
module.exports.ProgressTracker = require('./progress/ProgressTracker');
module.exports.ErrorHandler = require('./error/ErrorHandler');
module.exports.BatchManager = require('./batch/BatchManager');
module.exports.PerformanceMonitor = require('./performance/PerformanceMonitor');
module.exports.ProcessingAnalytics = require('./analytics/ProcessingAnalytics');

// Export format processors
module.exports.CSVProcessor = require('./formats/CSVProcessor');
module.exports.ExcelProcessor = require('./formats/ExcelProcessor');
module.exports.JSONProcessor = require('./formats/JSONProcessor');

// Export version
module.exports.version = require('../package.json').version;
