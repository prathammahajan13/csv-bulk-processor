const EventEmitter = require('events');
const fs = require('fs');
const stream = require('stream');
const { Transform } = stream;
const _ = require('lodash');

class StreamProcessor extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    this.activeStreams = new Map();
  }

  async processFile(filePath, formatProcessor, sessionId, options = {}) {
    return new Promise((resolve, reject) => {
      const results = {
        recordsProcessed: 0,
        errors: [],
        data: []
      };

      const fileStream = fs.createReadStream(filePath, {
        encoding: this.config.encoding || 'utf8',
        highWaterMark: this.config.chunkSize || 64 * 1024
      });

      this.activeStreams.set(sessionId, fileStream);

      // Create processing pipeline
      const processingStream = this._createProcessingStream(
        formatProcessor,
        sessionId,
        results,
        options
      );

      // Handle stream events
      fileStream.on('error', (error) => {
        this.emit('error', error);
        reject(error);
      });

      processingStream.on('error', (error) => {
        this.emit('error', error);
        reject(error);
      });

      processingStream.on('end', () => {
        this.activeStreams.delete(sessionId);
        resolve(results);
      });

      // Pipe streams
      fileStream
        .pipe(formatProcessor.createParser())
        .pipe(processingStream);
    });
  }

  _createProcessingStream(formatProcessor, sessionId, results, options) {
    let recordCount = 0;
    let batchBuffer = [];
    const batchSize = this.config.batchSize || 1000;
    const self = this;

    return new Transform({
      objectMode: true,
      transform(chunk, encoding, callback) {
        try {
          // Process chunk
          const processedChunk = formatProcessor.processChunk(chunk);
          
          if (processedChunk) {
            batchBuffer.push(processedChunk);
            recordCount++;

            // Emit progress
            self.emit('progress', {
              sessionId,
              recordsProcessed: recordCount,
              batchSize: batchBuffer.length
            });

            // Process batch if full
            if (batchBuffer.length >= batchSize) {
              self._processBatch(batchBuffer, results, options);
              batchBuffer = [];
            }
          }

          callback();
        } catch (error) {
          results.errors.push({
            record: recordCount,
            error: error.message,
            timestamp: new Date()
          });
          callback();
        }
      },

      flush(callback) {
        // Process remaining records
        if (batchBuffer.length > 0) {
          self._processBatch(batchBuffer, results, options);
        }

        results.recordsProcessed = recordCount;
        callback();
      }
    });
  }

  _processBatch(batch, results, options) {
    try {
      // Apply any batch processing logic here
      if (options.batchProcessor) {
        const processedBatch = options.batchProcessor(batch);
        results.data.push(...processedBatch);
      } else {
        results.data.push(...batch);
      }
    } catch (error) {
      results.errors.push({
        batch: batch.length,
        error: error.message,
        timestamp: new Date()
      });
    }
  }

  pauseStream(sessionId) {
    const stream = this.activeStreams.get(sessionId);
    if (stream) {
      stream.pause();
    }
  }

  resumeStream(sessionId) {
    const stream = this.activeStreams.get(sessionId);
    if (stream) {
      stream.resume();
    }
  }

  destroyStream(sessionId) {
    const stream = this.activeStreams.get(sessionId);
    if (stream) {
      stream.destroy();
      this.activeStreams.delete(sessionId);
    }
  }

  getActiveStreams() {
    return Array.from(this.activeStreams.keys());
  }
}

module.exports = StreamProcessor;
