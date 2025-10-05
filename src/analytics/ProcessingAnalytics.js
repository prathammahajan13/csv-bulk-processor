const EventEmitter = require('events');
const _ = require('lodash');

class ProcessingAnalytics extends EventEmitter {
  constructor() {
    super();
    this.analyticsData = new Map();
    this.reports = new Map();
  }

  async generateReport(sessionId, data) {
    const report = {
      sessionId,
      timestamp: Date.now(),
      processingTime: data.processingTime,
      recordsProcessed: data.recordsProcessed,
      errors: data.errors,
      format: data.format,
      metrics: this._calculateMetrics(data),
      insights: this._generateInsights(data),
      recommendations: this._generateRecommendations(data)
    };

    this.reports.set(sessionId, report);
    this.emit('report-generated', report);
    
    return report;
  }

  _calculateMetrics(data) {
    const metrics = {
      throughput: {
        recordsPerSecond: data.recordsProcessed / (data.processingTime / 1000),
        bytesPerSecond: 0, // Would need file size data
        efficiency: this._calculateEfficiency(data)
      },
      error: {
        errorRate: data.errors.length / data.recordsProcessed,
        errorTypes: this._categorizeErrors(data.errors),
        criticalErrors: data.errors.filter(e => e.severity === 'critical').length
      },
      performance: {
        averageProcessingTime: data.processingTime / data.recordsProcessed,
        memoryEfficiency: this._calculateMemoryEfficiency(data),
        cpuEfficiency: this._calculateCpuEfficiency(data)
      }
    };

    return metrics;
  }

  _calculateEfficiency(data) {
    // Calculate processing efficiency based on records processed vs time
    const expectedTime = data.recordsProcessed * 0.1; // Assume 0.1ms per record baseline
    return Math.min(1, expectedTime / data.processingTime);
  }

  _calculateMemoryEfficiency(data) {
    // This would need actual memory usage data
    return 0.8; // Placeholder
  }

  _calculateCpuEfficiency(data) {
    // This would need actual CPU usage data
    return 0.7; // Placeholder
  }

  _categorizeErrors(errors) {
    const categories = {};
    errors.forEach(error => {
      const category = error.type || 'unknown';
      categories[category] = (categories[category] || 0) + 1;
    });
    return categories;
  }

  _generateInsights(data) {
    const insights = [];

    // Throughput insights
    const throughput = data.recordsProcessed / (data.processingTime / 1000);
    if (throughput > 1000) {
      insights.push({
        type: 'performance',
        message: 'High throughput achieved',
        value: throughput,
        recommendation: 'Consider increasing batch size for even better performance'
      });
    } else if (throughput < 100) {
      insights.push({
        type: 'performance',
        message: 'Low throughput detected',
        value: throughput,
        recommendation: 'Consider optimizing data processing or reducing batch size'
      });
    }

    // Error insights
    const errorRate = data.errors.length / data.recordsProcessed;
    if (errorRate > 0.1) {
      insights.push({
        type: 'error',
        message: 'High error rate detected',
        value: errorRate,
        recommendation: 'Review data quality and validation rules'
      });
    } else if (errorRate === 0) {
      insights.push({
        type: 'quality',
        message: 'Perfect data quality',
        value: errorRate,
        recommendation: 'Excellent! No errors detected in processing'
      });
    }

    // Processing time insights
    if (data.processingTime > 60000) { // More than 1 minute
      insights.push({
        type: 'performance',
        message: 'Long processing time',
        value: data.processingTime,
        recommendation: 'Consider using streaming processing for large files'
      });
    }

    return insights;
  }

  _generateRecommendations(data) {
    const recommendations = [];

    // Performance recommendations
    if (data.processingTime > 30000) { // More than 30 seconds
      recommendations.push({
        category: 'performance',
        priority: 'high',
        title: 'Optimize Processing Speed',
        description: 'Consider implementing concurrent processing or increasing batch size',
        impact: 'Reduce processing time by 30-50%'
      });
    }

    // Error handling recommendations
    if (data.errors.length > 0) {
      recommendations.push({
        category: 'quality',
        priority: 'medium',
        title: 'Improve Error Handling',
        description: 'Implement better validation and error recovery mechanisms',
        impact: 'Reduce error rate and improve data quality'
      });
    }

    // Memory recommendations
    if (data.recordsProcessed > 100000) {
      recommendations.push({
        category: 'memory',
        priority: 'medium',
        title: 'Optimize Memory Usage',
        description: 'Consider using streaming processing for large datasets',
        impact: 'Reduce memory usage and improve scalability'
      });
    }

    return recommendations;
  }

  async getReport(sessionId) {
    return this.reports.get(sessionId);
  }

  async getAllReports() {
    return Array.from(this.reports.values());
  }

  async getReportsByTimeRange(startTime, endTime) {
    return Array.from(this.reports.values())
      .filter(report => report.timestamp >= startTime && report.timestamp <= endTime);
  }

  async getAverageMetrics(timeWindow = 3600000) { // 1 hour default
    const now = Date.now();
    const recentReports = Array.from(this.reports.values())
      .filter(report => now - report.timestamp < timeWindow);

    if (recentReports.length === 0) {
      return null;
    }

    return {
      averageProcessingTime: recentReports.reduce((sum, r) => sum + r.processingTime, 0) / recentReports.length,
      averageThroughput: recentReports.reduce((sum, r) => sum + r.metrics.throughput.recordsPerSecond, 0) / recentReports.length,
      averageErrorRate: recentReports.reduce((sum, r) => sum + r.metrics.error.errorRate, 0) / recentReports.length,
      averageEfficiency: recentReports.reduce((sum, r) => sum + r.metrics.throughput.efficiency, 0) / recentReports.length,
      totalRecordsProcessed: recentReports.reduce((sum, r) => sum + r.recordsProcessed, 0),
      totalErrors: recentReports.reduce((sum, r) => sum + r.errors.length, 0)
    };
  }

  async getPerformanceTrends(timeWindow = 3600000) {
    const now = Date.now();
    const recentReports = Array.from(this.reports.values())
      .filter(report => now - report.timestamp < timeWindow)
      .sort((a, b) => a.timestamp - b.timestamp);

    if (recentReports.length < 2) {
      return null;
    }

    const trends = {
      throughput: this._calculateTrend(recentReports.map(r => r.metrics.throughput.recordsPerSecond)),
      errorRate: this._calculateTrend(recentReports.map(r => r.metrics.error.errorRate)),
      efficiency: this._calculateTrend(recentReports.map(r => r.metrics.throughput.efficiency)),
      processingTime: this._calculateTrend(recentReports.map(r => r.processingTime))
    };

    return trends;
  }

  _calculateTrend(values) {
    if (values.length < 2) return 'stable';

    const firstHalf = values.slice(0, Math.floor(values.length / 2));
    const secondHalf = values.slice(Math.floor(values.length / 2));

    const firstAvg = firstHalf.reduce((sum, v) => sum + v, 0) / firstHalf.length;
    const secondAvg = secondHalf.reduce((sum, v) => sum + v, 0) / secondHalf.length;

    const change = (secondAvg - firstAvg) / firstAvg;

    if (change > 0.1) return 'improving';
    if (change < -0.1) return 'declining';
    return 'stable';
  }

  async getTopInsights(limit = 10) {
    const allReports = Array.from(this.reports.values());
    const allInsights = allReports.flatMap(report => report.insights);
    
    // Group insights by type and count occurrences
    const insightCounts = {};
    allInsights.forEach(insight => {
      const key = `${insight.type}:${insight.message}`;
      insightCounts[key] = (insightCounts[key] || 0) + 1;
    });

    // Sort by count and return top insights
    return Object.entries(insightCounts)
      .sort(([,a], [,b]) => b - a)
      .slice(0, limit)
      .map(([key, count]) => {
        const [type, message] = key.split(':');
        return { type, message, count };
      });
  }

  async getRecommendationsSummary() {
    const allReports = Array.from(this.reports.values());
    const allRecommendations = allReports.flatMap(report => report.recommendations);
    
    // Group recommendations by category
    const recommendationsByCategory = {};
    allRecommendations.forEach(rec => {
      if (!recommendationsByCategory[rec.category]) {
        recommendationsByCategory[rec.category] = [];
      }
      recommendationsByCategory[rec.category].push(rec);
    });

    return recommendationsByCategory;
  }

  async exportReport(sessionId, format = 'json') {
    const report = this.reports.get(sessionId);
    if (!report) return null;

    switch (format) {
      case 'json':
        return JSON.stringify(report, null, 2);
      case 'csv':
        return this._convertToCSV(report);
      case 'summary':
        return this._generateSummary(report);
      default:
        return report;
    }
  }

  _convertToCSV(report) {
    const rows = [];
    rows.push(['Metric', 'Value']);
    rows.push(['Processing Time', report.processingTime]);
    rows.push(['Records Processed', report.recordsProcessed]);
    rows.push(['Error Rate', report.metrics.error.errorRate]);
    rows.push(['Throughput', report.metrics.throughput.recordsPerSecond]);
    rows.push(['Efficiency', report.metrics.throughput.efficiency]);
    
    return rows.map(row => row.join(',')).join('\n');
  }

  _generateSummary(report) {
    return `
Processing Summary for Session ${report.sessionId}
===============================================
Processing Time: ${report.processingTime}ms
Records Processed: ${report.recordsProcessed}
Error Rate: ${(report.metrics.error.errorRate * 100).toFixed(2)}%
Throughput: ${report.metrics.throughput.recordsPerSecond.toFixed(2)} records/sec
Efficiency: ${(report.metrics.throughput.efficiency * 100).toFixed(2)}%

Top Insights:
${report.insights.map(insight => `- ${insight.message}: ${insight.recommendation}`).join('\n')}

Recommendations:
${report.recommendations.map(rec => `- ${rec.title}: ${rec.description}`).join('\n')}
    `.trim();
  }

  clearReports() {
    this.reports.clear();
  }

  clearReport(sessionId) {
    this.reports.delete(sessionId);
  }
}

module.exports = ProcessingAnalytics;
