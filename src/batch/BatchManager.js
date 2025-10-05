const EventEmitter = require('events');
const _ = require('lodash');

class BatchManager extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    this.batches = new Map();
    this.batchQueue = [];
    this.processingBatches = new Set();
  }

  async createBatch(data, options = {}) {
    if (!this.config.enabled) return data;

    const batchId = this._generateBatchId();
    const batchSize = options.batchSize || this.config.size;
    
    const batch = {
      id: batchId,
      data: data,
      size: batchSize,
      status: 'created',
      createdAt: Date.now(),
      processedAt: null,
      completedAt: null,
      errors: [],
      results: []
    };

    this.batches.set(batchId, batch);
    this.batchQueue.push(batchId);

    this.emit('batch-created', batch);
    return batch;
  }

  async processBatch(batchId, processor) {
    const batch = this.batches.get(batchId);
    if (!batch) {
      throw new Error(`Batch ${batchId} not found`);
    }

    if (batch.status !== 'created') {
      throw new Error(`Batch ${batchId} is not in created status`);
    }

    batch.status = 'processing';
    batch.processedAt = Date.now();
    this.processingBatches.add(batchId);

    this.emit('batch-processing-started', batch);

    try {
      // Split data into chunks
      const chunks = this._splitIntoChunks(batch.data, batch.size);
      
      // Process each chunk
      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const chunkResult = await this._processChunk(chunk, processor, batchId, i);
        
        batch.results.push(chunkResult);
        
        // Emit progress
        this.emit('batch-progress', {
          batchId,
          chunkIndex: i,
          totalChunks: chunks.length,
          progress: ((i + 1) / chunks.length) * 100
        });
      }

      batch.status = 'completed';
      batch.completedAt = Date.now();
      this.processingBatches.delete(batchId);

      this.emit('batch-completed', batch);
      return batch;

    } catch (error) {
      batch.status = 'failed';
      batch.errors.push(error);
      this.processingBatches.delete(batchId);

      this.emit('batch-failed', { batch, error });
      throw error;
    }
  }

  async _processChunk(chunk, processor, batchId, chunkIndex) {
    try {
      const startTime = Date.now();
      const result = await processor(chunk);
      const endTime = Date.now();

      return {
        chunkIndex,
        recordsProcessed: chunk.length,
        result,
        processingTime: endTime - startTime,
        success: true
      };
    } catch (error) {
      return {
        chunkIndex,
        recordsProcessed: chunk.length,
        error: error.message,
        processingTime: 0,
        success: false
      };
    }
  }

  _splitIntoChunks(data, chunkSize) {
    if (!Array.isArray(data)) {
      return [data];
    }

    const chunks = [];
    for (let i = 0; i < data.length; i += chunkSize) {
      chunks.push(data.slice(i, i + chunkSize));
    }
    return chunks;
  }

  async optimizeBatch(batchId) {
    if (!this.config.optimization) return;

    const batch = this.batches.get(batchId);
    if (!batch) return;

    // Analyze batch performance
    const analysis = this._analyzeBatchPerformance(batch);
    
    // Apply optimizations
    const optimizations = this._getOptimizations(analysis);
    
    // Update batch with optimizations
    batch.optimizations = optimizations;
    
    this.emit('batch-optimized', { batch, analysis, optimizations });
  }

  _analyzeBatchPerformance(batch) {
    const results = batch.results || [];
    
    return {
      totalRecords: batch.data.length,
      totalChunks: results.length,
      averageProcessingTime: results.reduce((sum, r) => sum + r.processingTime, 0) / results.length,
      successRate: results.filter(r => r.success).length / results.length,
      errorRate: results.filter(r => !r.success).length / results.length,
      throughput: batch.data.length / ((batch.completedAt - batch.processedAt) / 1000)
    };
  }

  _getOptimizations(analysis) {
    const optimizations = [];

    if (analysis.errorRate > 0.1) {
      optimizations.push({
        type: 'error-handling',
        description: 'High error rate detected, consider improving error handling'
      });
    }

    if (analysis.averageProcessingTime > 1000) {
      optimizations.push({
        type: 'performance',
        description: 'Slow processing detected, consider reducing batch size'
      });
    }

    if (analysis.throughput < 100) {
      optimizations.push({
        type: 'throughput',
        description: 'Low throughput detected, consider optimizing processor'
      });
    }

    return optimizations;
  }

  async scheduleBatch(batchId, schedule) {
    if (!this.config.scheduling) return;

    const batch = this.batches.get(batchId);
    if (!batch) return;

    batch.schedule = schedule;
    batch.status = 'scheduled';

    this.emit('batch-scheduled', { batch, schedule });
  }

  async getBatch(batchId) {
    return this.batches.get(batchId);
  }

  async getAllBatches() {
    return Array.from(this.batches.values());
  }

  async getActiveBatches() {
    return Array.from(this.batches.values())
      .filter(batch => batch.status === 'processing');
  }

  async getQueuedBatches() {
    return this.batchQueue.map(id => this.batches.get(id));
  }

  async getBatchStats(batchId) {
    const batch = this.batches.get(batchId);
    if (!batch) return null;

    const results = batch.results || [];
    
    return {
      id: batchId,
      status: batch.status,
      totalRecords: batch.data.length,
      totalChunks: results.length,
      recordsProcessed: results.reduce((sum, r) => sum + r.recordsProcessed, 0),
      successRate: results.filter(r => r.success).length / results.length,
      averageProcessingTime: results.reduce((sum, r) => sum + r.processingTime, 0) / results.length,
      totalProcessingTime: batch.completedAt ? batch.completedAt - batch.processedAt : 0,
      errors: batch.errors.length
    };
  }

  async getOverallStats() {
    const batches = Array.from(this.batches.values());
    
    return {
      totalBatches: batches.length,
      activeBatches: batches.filter(b => b.status === 'processing').length,
      completedBatches: batches.filter(b => b.status === 'completed').length,
      failedBatches: batches.filter(b => b.status === 'failed').length,
      queuedBatches: this.batchQueue.length,
      totalRecordsProcessed: batches.reduce((sum, b) => sum + b.data.length, 0),
      averageBatchSize: batches.reduce((sum, b) => sum + b.data.length, 0) / batches.length,
      averageProcessingTime: batches
        .filter(b => b.completedAt)
        .reduce((sum, b) => sum + (b.completedAt - b.processedAt), 0) / batches.length
    };
  }

  async clearBatch(batchId) {
    const batch = this.batches.get(batchId);
    if (batch) {
      this.batches.delete(batchId);
      this.batchQueue = this.batchQueue.filter(id => id !== batchId);
      this.processingBatches.delete(batchId);
    }
  }

  async clearAllBatches() {
    this.batches.clear();
    this.batchQueue = [];
    this.processingBatches.clear();
  }

  _generateBatchId() {
    return `batch_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  // Utility methods
  getOptimalBatchSize(dataSize, processingTime) {
    // Calculate optimal batch size based on data size and processing time
    const baseSize = this.config.size;
    const maxSize = baseSize * 2;
    const minSize = Math.max(1, Math.floor(baseSize / 2));
    
    // Adjust based on processing time
    if (processingTime > 1000) {
      return Math.max(minSize, Math.floor(baseSize / 2));
    } else if (processingTime < 100) {
      return Math.min(maxSize, baseSize * 2);
    }
    
    return baseSize;
  }

  estimateProcessingTime(dataSize, batchSize) {
    const numberOfBatches = Math.ceil(dataSize / batchSize);
    const averageBatchTime = 500; // milliseconds
    return numberOfBatches * averageBatchTime;
  }
}

module.exports = BatchManager;
