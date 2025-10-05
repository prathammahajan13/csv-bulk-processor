const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const _ = require('lodash');

class ProgressTracker extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    this.sessions = new Map();
    this.checkpoints = new Map();
    this.progressData = new Map();
  }

  async startSession(sessionId, filePath) {
    if (!this.config.enabled) return;

    const session = {
      id: sessionId,
      filePath,
      startTime: Date.now(),
      status: 'running',
      recordsProcessed: 0,
      totalRecords: 0,
      errors: [],
      checkpoints: []
    };

    this.sessions.set(sessionId, session);
    this.progressData.set(sessionId, {
      current: 0,
      total: 0,
      percentage: 0,
      speed: 0,
      eta: null
    });

    this.emit('session-started', session);
  }

  async updateProgress(sessionId, progress) {
    if (!this.config.enabled) return;

    const session = this.sessions.get(sessionId);
    if (!session) return;

    // Update session data
    session.recordsProcessed = progress.recordsProcessed || session.recordsProcessed;
    session.totalRecords = progress.totalRecords || session.totalRecords;
    
    if (progress.errors) {
      session.errors.push(...progress.errors);
    }

    // Update progress data
    const progressData = this.progressData.get(sessionId);
    progressData.current = session.recordsProcessed;
    progressData.total = session.totalRecords;
    progressData.percentage = session.totalRecords > 0 ? 
      (session.recordsProcessed / session.totalRecords) * 100 : 0;

    // Calculate speed and ETA
    const elapsed = Date.now() - session.startTime;
    if (elapsed > 0) {
      progressData.speed = (session.recordsProcessed / elapsed) * 1000; // records per second
      
      if (progressData.speed > 0 && session.totalRecords > session.recordsProcessed) {
        const remaining = session.totalRecords - session.recordsProcessed;
        progressData.eta = Math.round(remaining / progressData.speed * 1000); // milliseconds
      }
    }

    this.emit('progress-updated', {
      sessionId,
      progress: progressData,
      session
    });
  }

  async createCheckpoint(sessionId) {
    if (!this.config.enabled || !this.config.checkpoints) return null;

    const session = this.sessions.get(sessionId);
    if (!session) return null;

    const checkpoint = {
      id: `checkpoint_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      sessionId,
      timestamp: Date.now(),
      recordsProcessed: session.recordsProcessed,
      totalRecords: session.totalRecords,
      errors: [...session.errors],
      data: {
        progress: this.progressData.get(sessionId),
        session: _.cloneDeep(session)
      }
    };

    this.checkpoints.set(checkpoint.id, checkpoint);
    session.checkpoints.push(checkpoint.id);

    this.emit('checkpoint-created', checkpoint);
    return checkpoint;
  }

  async resumeFromCheckpoint(sessionId, checkpointId) {
    if (!this.config.enabled || !this.config.resumable) return null;

    const checkpoint = this.checkpoints.get(checkpointId);
    if (!checkpoint || checkpoint.sessionId !== sessionId) {
      throw new Error('Invalid checkpoint');
    }

    // Restore session state
    const session = this.sessions.get(sessionId);
    if (session) {
      session.recordsProcessed = checkpoint.recordsProcessed;
      session.totalRecords = checkpoint.totalRecords;
      session.errors = [...checkpoint.errors];
      session.status = 'resumed';
    }

    // Restore progress data
    this.progressData.set(sessionId, checkpoint.data.progress);

    this.emit('session-resumed', {
      sessionId,
      checkpoint,
      session
    });

    return checkpoint;
  }

  async completeSession(sessionId) {
    if (!this.config.enabled) return;

    const session = this.sessions.get(sessionId);
    if (!session) return;

    session.status = 'completed';
    session.endTime = Date.now();
    session.duration = session.endTime - session.startTime;

    this.emit('session-completed', session);
  }

  async getProgress(sessionId) {
    if (!this.config.enabled) return null;

    const session = this.sessions.get(sessionId);
    const progressData = this.progressData.get(sessionId);

    if (!session || !progressData) return null;

    return {
      session,
      progress: progressData,
      checkpoints: session.checkpoints.map(id => this.checkpoints.get(id))
    };
  }

  async getAllSessions() {
    return Array.from(this.sessions.values());
  }

  async getActiveSessions() {
    return Array.from(this.sessions.values()).filter(s => s.status === 'running');
  }

  async getCompletedSessions() {
    return Array.from(this.sessions.values()).filter(s => s.status === 'completed');
  }

  async getSessionStats(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    const progressData = this.progressData.get(sessionId);
    if (!progressData) return null;

    return {
      sessionId,
      status: session.status,
      recordsProcessed: session.recordsProcessed,
      totalRecords: session.totalRecords,
      percentage: progressData.percentage,
      speed: progressData.speed,
      eta: progressData.eta,
      errors: session.errors.length,
      duration: session.endTime ? session.endTime - session.startTime : Date.now() - session.startTime,
      checkpoints: session.checkpoints.length
    };
  }

  async saveProgressToFile(sessionId, filePath) {
    const progress = await this.getProgress(sessionId);
    if (!progress) return false;

    try {
      const data = JSON.stringify(progress, null, 2);
      fs.writeFileSync(filePath, data);
      return true;
    } catch (error) {
      this.emit('error', error);
      return false;
    }
  }

  async loadProgressFromFile(filePath) {
    try {
      const data = fs.readFileSync(filePath, 'utf8');
      const progress = JSON.parse(data);
      
      // Restore session and progress data
      this.sessions.set(progress.session.id, progress.session);
      this.progressData.set(progress.session.id, progress.progress);
      
      // Restore checkpoints
      progress.checkpoints.forEach(checkpoint => {
        this.checkpoints.set(checkpoint.id, checkpoint);
      });

      return progress;
    } catch (error) {
      this.emit('error', error);
      return null;
    }
  }

  async clearSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (session) {
      // Remove checkpoints
      session.checkpoints.forEach(checkpointId => {
        this.checkpoints.delete(checkpointId);
      });
      
      // Remove session and progress data
      this.sessions.delete(sessionId);
      this.progressData.delete(sessionId);
    }
  }

  async clearAllSessions() {
    this.sessions.clear();
    this.checkpoints.clear();
    this.progressData.clear();
  }

  // Utility methods
  getProgressSummary() {
    const sessions = Array.from(this.sessions.values());
    const checkpoints = Array.from(this.checkpoints.values());

    return {
      totalSessions: sessions.length,
      activeSessions: sessions.filter(s => s.status === 'running').length,
      completedSessions: sessions.filter(s => s.status === 'completed').length,
      totalCheckpoints: checkpoints.length,
      totalRecordsProcessed: sessions.reduce((sum, s) => sum + s.recordsProcessed, 0),
      totalErrors: sessions.reduce((sum, s) => sum + s.errors.length, 0)
    };
  }

  getAverageProcessingSpeed() {
    const completedSessions = Array.from(this.sessions.values())
      .filter(s => s.status === 'completed' && s.duration > 0);

    if (completedSessions.length === 0) return 0;

    const totalSpeed = completedSessions.reduce((sum, session) => {
      return sum + (session.recordsProcessed / session.duration * 1000);
    }, 0);

    return totalSpeed / completedSessions.length;
  }
}

module.exports = ProgressTracker;
