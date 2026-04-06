module.exports = {
  apps: [{
    name: 'guardtour-api',
    script: 'src/server.js',
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '256M',
    env: {
      NODE_ENV: 'production',
      PORT: 4500
    },
    error_file: '/opt/guardtour/logs/error.log',
    out_file: '/opt/guardtour/logs/out.log',
    merge_logs: true,
    log_date_format: 'YYYY-MM-DD HH:mm:ss Z'
  }]
};
