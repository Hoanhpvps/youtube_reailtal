const mysql = require('mysql2/promise');

// Railway tự động inject DATABASE_URL hoặc có thể dùng các biến riêng lẻ
let pool;

if (process.env.DATABASE_URL) {
  // Railway style: mysql://user:pass@host:port/database
  pool = mysql.createPool({
    uri: process.env.DATABASE_URL,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0
  });
  console.log('✅ Kết nối MySQL qua DATABASE_URL');
} else {
  // Fallback: dùng biến riêng lẻ (cho Clever Cloud hoặc local)
  pool = mysql.createPool({
    host:     process.env.MYSQL_ADDON_HOST || process.env.MYSQL_HOST || 'localhost',
    port:     process.env.MYSQL_ADDON_PORT || process.env.MYSQL_PORT || 3306,
    user:     process.env.MYSQL_ADDON_USER || process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_ADDON_PASSWORD || process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_ADDON_DB || process.env.MYSQL_DATABASE || 'youtube_bot',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0
  });
  console.log('✅ Kết nối MySQL qua biến riêng lẻ');
}

// Khởi tạo bảng
async function initDB() {
  const conn = await pool.getConnection();
  try {
    console.log('🔄 Đang khởi tạo database...');
    
    await conn.query(`
      CREATE TABLE IF NOT EXISTS channels (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        schedule TEXT,
        content_type VARCHAR(32) DEFAULT 'both',
        is_running TINYINT DEFAULT 0,
        last_video_id VARCHAR(64),
        last_checked VARCHAR(64),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    await conn.query(`
      CREATE TABLE IF NOT EXISTS channel_services (
        id INT AUTO_INCREMENT PRIMARY KEY,
        channel_id VARCHAR(64) NOT NULL,
        service_id VARCHAR(64) NOT NULL,
        quantity INT NOT NULL,
        FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    await conn.query(`
      CREATE TABLE IF NOT EXISTS processed_videos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        channel_id VARCHAR(64) NOT NULL,
        video_id VARCHAR(64) NOT NULL,
        video_title TEXT,
        video_url TEXT,
        is_livestream TINYINT DEFAULT 0,
        processed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE,
        UNIQUE KEY uq_channel_video (channel_id, video_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    await conn.query(`
      CREATE TABLE IF NOT EXISTS video_orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        processed_video_id INT NOT NULL,
        service_id VARCHAR(64) NOT NULL,
        order_id VARCHAR(64) NOT NULL,
        quantity INT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (processed_video_id) REFERENCES processed_videos(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    await conn.query(`
      CREATE TABLE IF NOT EXISTS logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        channel_id VARCHAR(64),
        message TEXT NOT NULL,
        type VARCHAR(32) DEFAULT 'info',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`config\` (
        \`key\` VARCHAR(128) PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    console.log('✅ Database tables sẵn sàng');
  } catch (error) {
    console.error('❌ Lỗi khởi tạo database:', error.message);
    throw error;
  } finally {
    conn.release();
  }
}

// Database functions
async function getConfig(key) {
  const [rows] = await pool.query('SELECT value FROM `config` WHERE `key` = ?', [key]);
  return rows.length > 0 ? rows[0].value : null;
}

async function setConfig(key, value) {
  await pool.query(
    'INSERT INTO `config` (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = ?',
    [key, value, value]
  );
}

async function getAllChannels() {
  const [rows] = await pool.query('SELECT * FROM channels ORDER BY created_at DESC');
  return rows;
}

async function getChannel(id) {
  const [rows] = await pool.query('SELECT * FROM channels WHERE id = ?', [id]);
  return rows[0] || null;
}

async function addChannel(channel) {
  await pool.query(
    `INSERT INTO channels (id, name, schedule, content_type, is_running, last_video_id, last_checked)
     VALUES (?, ?, ?, ?, 0, NULL, NULL)`,
    [channel.id, channel.name, channel.schedule || '', channel.content_type || 'both']
  );
}

async function updateChannel(id, data) {
  const fields = [], values = [];
  if (data.name !== undefined)         { fields.push('name = ?');          values.push(data.name); }
  if (data.schedule !== undefined)      { fields.push('schedule = ?');      values.push(data.schedule); }
  if (data.content_type !== undefined)  { fields.push('content_type = ?');  values.push(data.content_type); }
  if (data.is_running !== undefined)    { fields.push('is_running = ?');    values.push(data.is_running ? 1 : 0); }
  if (data.last_video_id !== undefined) { fields.push('last_video_id = ?'); values.push(data.last_video_id); }
  if (data.last_checked !== undefined)  { fields.push('last_checked = ?');  values.push(data.last_checked); }
  if (!fields.length) return;
  values.push(id);
  await pool.query(`UPDATE channels SET ${fields.join(', ')} WHERE id = ?`, values);
}

async function deleteChannel(id) {
  await pool.query('DELETE FROM channels WHERE id = ?', [id]);
}

async function getChannelServices(channelId) {
  const [rows] = await pool.query('SELECT * FROM channel_services WHERE channel_id = ?', [channelId]);
  return rows;
}

async function setChannelServices(channelId, services) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM channel_services WHERE channel_id = ?', [channelId]);
    for (const s of services) {
      await conn.query(
        'INSERT INTO channel_services (channel_id, service_id, quantity) VALUES (?, ?, ?)',
        [channelId, s.serviceId, s.quantity]
      );
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function getProcessedVideo(channelId, videoId) {
  const [rows] = await pool.query(
    'SELECT * FROM processed_videos WHERE channel_id = ? AND video_id = ?',
    [channelId, videoId]
  );
  return rows[0] || null;
}

async function addProcessedVideo(channelId, videoId, title, url, isLivestream = false) {
  const [result] = await pool.query(
    `INSERT INTO processed_videos (channel_id, video_id, video_title, video_url, is_livestream)
     VALUES (?, ?, ?, ?, ?)`,
    [channelId, videoId, title, url, isLivestream ? 1 : 0]
  );
  return result.insertId;
}

async function getChannelProcessedVideos(channelId) {
  const [rows] = await pool.query(
    'SELECT * FROM processed_videos WHERE channel_id = ? ORDER BY processed_at DESC',
    [channelId]
  );
  return rows;
}

async function addVideoOrder(processedVideoId, serviceId, orderId, quantity) {
  await pool.query(
    'INSERT INTO video_orders (processed_video_id, service_id, order_id, quantity) VALUES (?, ?, ?, ?)',
    [processedVideoId, serviceId, orderId, quantity]
  );
}

async function getVideoOrders(processedVideoId) {
  const [rows] = await pool.query(
    'SELECT * FROM video_orders WHERE processed_video_id = ?',
    [processedVideoId]
  );
  return rows;
}

async function hasServiceOrder(processedVideoId, serviceId) {
  const [rows] = await pool.query(
    'SELECT COUNT(*) as count FROM video_orders WHERE processed_video_id = ? AND service_id = ?',
    [processedVideoId, serviceId]
  );
  return rows[0].count > 0;
}

async function addLog(message, type = 'info', channelId = null) {
  await pool.query(
    'INSERT INTO logs (channel_id, message, type) VALUES (?, ?, ?)',
    [channelId, message, type]
  );
}

async function getLogs(limit = 200) {
  const [rows] = await pool.query(
    'SELECT * FROM logs ORDER BY created_at DESC LIMIT ?',
    [limit]
  );
  return rows;
}

async function clearLogs() {
  await pool.query('DELETE FROM logs');
}

async function getChannelStats(channelId) {
  const [[vRow]] = await pool.query(
    'SELECT COUNT(*) as count FROM processed_videos WHERE channel_id = ?',
    [channelId]
  );
  const [[oRow]] = await pool.query(
    `SELECT COUNT(*) as count FROM video_orders vo
     JOIN processed_videos pv ON vo.processed_video_id = pv.id
     WHERE pv.channel_id = ?`,
    [channelId]
  );
  return {
    videosProcessed: vRow.count,
    ordersCreated: oRow.count
  };
}

module.exports = {
  pool,
  initDB,
  getConfig,
  setConfig,
  getAllChannels,
  getChannel,
  addChannel,
  updateChannel,
  deleteChannel,
  getChannelServices,
  setChannelServices,
  getProcessedVideo,
  addProcessedVideo,
  getChannelProcessedVideos,
  addVideoOrder,
  getVideoOrders,
  hasServiceOrder,
  addLog,
  getLogs,
  clearLogs,
  getChannelStats
};
