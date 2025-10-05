const EventEmitter = require('events');
const os = require('os');
const process = require('process');

class PerformanceMonitor extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    this.metrics = new Map();
    this.monitoringSessions = new Map();
    this.performanceHistory = [];
  }

  startMonitoring(sessionId) {
    if (!this.config.enabled) return;

    const monitoringData = {
      sessionId,
      startTime: Date.now(),
      startMemory: process.memoryUsage(),
      startCpu: process.cpuUsage(),
      metrics: {
        memory: [],
        cpu: [],
        throughput: [],
        errors: []
      }
    };

    this.monitoringSessions.set(sessionId, monitoringData);

    // Start periodic monitoring
    const interval = setInterval(() => {
      this._collectMetrics(sessionId);
    }, 1000); // Collect metrics every second

    monitoringData.interval = interval;

    this.emit('monitoring-started', { sessionId });
  }

  stopMonitoring(sessionId) {
    const monitoringData = this.monitoringSessions.get(sessionId);
    if (!monitoringData) return;

    // Clear interval
    if (monitoringData.interval) {
      clearInterval(monitoringData.interval);
    }

    // Calculate final metrics
    const finalMetrics = this._calculateFinalMetrics(monitoringData);
    
    // Store in history
    this.performanceHistory.push({
      sessionId,
      ...finalMetrics,
      timestamp: Date.now()
    });

    // Clean up
    this.monitoringSessions.delete(sessionId);

    this.emit('monitoring-stopped', { sessionId, metrics: finalMetrics });
  }

  _collectMetrics(sessionId) {
    const monitoringData = this.monitoringSessions.get(sessionId);
    if (!monitoringData) return;

    const currentTime = Date.now();
    const memoryUsage = process.memoryUsage();
    const cpuUsage = process.cpuUsage(monitoringData.startCpu);

    // Memory metrics
    monitoringData.metrics.memory.push({
      timestamp: currentTime,
      rss: memoryUsage.rss,
      heapTotal: memoryUsage.heapTotal,
      heapUsed: memoryUsage.heapUsed,
      external: memoryUsage.external
    });

    // CPU metrics
    monitoringData.metrics.cpu.push({
      timestamp: currentTime,
      user: cpuUsage.user,
      system: cpuUsage.system
    });

    // Emit real-time metrics
    this.emit('metrics-collected', {
      sessionId,
      memory: memoryUsage,
      cpu: cpuUsage,
      timestamp: currentTime
    });
  }

  _calculateFinalMetrics(monitoringData) {
    const duration = Date.now() - monitoringData.startTime;
    const memoryMetrics = monitoringData.metrics.memory;
    const cpuMetrics = monitoringData.metrics.cpu;

    return {
      duration,
      memory: {
        peak: Math.max(...memoryMetrics.map(m => m.rss)),
        average: memoryMetrics.reduce((sum, m) => sum + m.rss, 0) / memoryMetrics.length,
        final: memoryMetrics[memoryMetrics.length - 1]?.rss || 0,
        heapPeak: Math.max(...memoryMetrics.map(m => m.heapUsed)),
        heapAverage: memoryMetrics.reduce((sum, m) => sum + m.heapUsed, 0) / memoryMetrics.length
      },
      cpu: {
        total: cpuMetrics[cpuMetrics.length - 1]?.user + cpuMetrics[cpuMetrics.length - 1]?.system || 0,
        average: cpuMetrics.reduce((sum, m) => sum + m.user + m.system, 0) / cpuMetrics.length
      },
      throughput: this._calculateThroughput(monitoringData),
      efficiency: this._calculateEfficiency(monitoringData)
    };
  }

  _calculateThroughput(monitoringData) {
    // This would need to be updated with actual processing data
    const duration = Date.now() - monitoringData.startTime;
    return {
      recordsPerSecond: 0, // Would be calculated from actual processing data
      bytesPerSecond: 0,   // Would be calculated from actual processing data
      duration
    };
  }

  _calculateEfficiency(monitoringData) {
    const memoryMetrics = monitoringData.metrics.memory;
    const cpuMetrics = monitoringData.metrics.cpu;

    const memoryEfficiency = memoryMetrics.length > 0 ? 
      memoryMetrics.reduce((sum, m) => sum + m.heapUsed, 0) / memoryMetrics.length : 0;
    
    const cpuEfficiency = cpuMetrics.length > 0 ? 
      cpuMetrics.reduce((sum, m) => sum + m.user + m.system, 0) / cpuMetrics.length : 0;

    return {
      memoryEfficiency,
      cpuEfficiency,
      overallEfficiency: (memoryEfficiency + cpuEfficiency) / 2
    };
  }

  getMemoryUsage() {
    const usage = process.memoryUsage();
    return {
      rss: usage.rss,
      heapTotal: usage.heapTotal,
      heapUsed: usage.heapUsed,
      external: usage.external,
      arrayBuffers: usage.arrayBuffers
    };
  }

  getCpuUsage() {
    const usage = process.cpuUsage();
    return {
      user: usage.user,
      system: usage.system
    };
  }

  getSystemInfo() {
    return {
      platform: os.platform(),
      arch: os.arch(),
      cpus: os.cpus().length,
      totalMemory: os.totalmem(),
      freeMemory: os.freemem(),
      uptime: os.uptime(),
      nodeVersion: process.version,
      pid: process.pid
    };
  }

  getMetrics(sessionId = null) {
    if (sessionId) {
      return this.monitoringSessions.get(sessionId) || null;
    }
    
    return {
      activeSessions: Array.from(this.monitoringSessions.keys()),
      history: this.performanceHistory,
      currentMemory: this.getMemoryUsage(),
      currentCpu: this.getCpuUsage(),
      systemInfo: this.getSystemInfo()
    };
  }

  getPerformanceHistory(limit = 100) {
    return this.performanceHistory
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, limit);
  }

  getAveragePerformance() {
    if (this.performanceHistory.length === 0) {
      return null;
    }

    const totalSessions = this.performanceHistory.length;
    
    return {
      averageDuration: this.performanceHistory.reduce((sum, h) => sum + h.duration, 0) / totalSessions,
      averageMemoryPeak: this.performanceHistory.reduce((sum, h) => sum + h.memory.peak, 0) / totalSessions,
      averageMemoryUsage: this.performanceHistory.reduce((sum, h) => sum + h.memory.average, 0) / totalSessions,
      averageCpuUsage: this.performanceHistory.reduce((sum, h) => sum + h.cpu.average, 0) / totalSessions,
      averageEfficiency: this.performanceHistory.reduce((sum, h) => sum + h.efficiency.overallEfficiency, 0) / totalSessions
    };
  }

  getPerformanceTrends(timeWindow = 3600000) { // 1 hour default
    const now = Date.now();
    const recentHistory = this.performanceHistory
      .filter(h => now - h.timestamp < timeWindow);

    if (recentHistory.length === 0) {
      return null;
    }

    return {
      timeWindow,
      sessionCount: recentHistory.length,
      averageDuration: recentHistory.reduce((sum, h) => sum + h.duration, 0) / recentHistory.length,
      averageMemoryUsage: recentHistory.reduce((sum, h) => sum + h.memory.average, 0) / recentHistory.length,
      averageCpuUsage: recentHistory.reduce((sum, h) => sum + h.cpu.average, 0) / recentHistory.length,
      performanceTrend: this._calculateTrend(recentHistory)
    };
  }

  _calculateTrend(history) {
    if (history.length < 2) return 'stable';

    const firstHalf = history.slice(0, Math.floor(history.length / 2));
    const secondHalf = history.slice(Math.floor(history.length / 2));

    const firstAvg = firstHalf.reduce((sum, h) => sum + h.efficiency.overallEfficiency, 0) / firstHalf.length;
    const secondAvg = secondHalf.reduce((sum, h) => sum + h.efficiency.overallEfficiency, 0) / secondHalf.length;

    const change = (secondAvg - firstAvg) / firstAvg;

    if (change > 0.1) return 'improving';
    if (change < -0.1) return 'declining';
    return 'stable';
  }

  optimizePerformance(sessionId) {
    if (!this.config.optimization) return;

    const monitoringData = this.monitoringSessions.get(sessionId);
    if (!monitoringData) return;

    const optimizations = [];

    // Memory optimization
    const currentMemory = this.getMemoryUsage();
    if (currentMemory.heapUsed > currentMemory.heapTotal * 0.8) {
      optimizations.push({
        type: 'memory',
        description: 'High memory usage detected, consider garbage collection',
        action: 'gc'
      });
    }

    // CPU optimization
    const cpuMetrics = monitoringData.metrics.cpu;
    if (cpuMetrics.length > 0) {
      const recentCpu = cpuMetrics.slice(-5);
      const avgCpu = recentCpu.reduce((sum, m) => sum + m.user + m.system, 0) / recentCpu.length;
      
      if (avgCpu > 1000000) { // 1 second of CPU time
        optimizations.push({
          type: 'cpu',
          description: 'High CPU usage detected, consider reducing processing load',
          action: 'throttle'
        });
      }
    }

    this.emit('optimization-suggested', { sessionId, optimizations });
    return optimizations;
  }

  clearHistory() {
    this.performanceHistory = [];
  }

  clearSession(sessionId) {
    this.monitoringSessions.delete(sessionId);
  }
}

module.exports = PerformanceMonitor;
