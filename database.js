const mysql = require('mysql2/promise');

// ═══════════════════════════════════════════════════════════════════════════
// KẾT NỐI MYSQL - Tự động detect Railway hoặc local
// ═══════════════════════════════════════════════════════════════════════════

let poolConfig;

if (process.env.DATABASE_URL) {
  // Railway style: mysql://user:pass@host:port/database
  poolConfig = {
    uri: process.env.DATABASE_URL,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0
  };
  console.log('✅ Kết nối MySQL qua DATABASE_URL');
} else {
  // Fallback: Railway biến riêng lẻ (MYSQLHOST, MYSQLUSER...) hoặc local
  poolConfig = {
    host:     process.env.MYSQLHOST || process.env.MYSQL_ADDON_HOST || process.env.MYSQL_HOST || 'localhost',
    port:     parseInt(process.env.MYSQLPORT || process.env.MYSQL_ADDON_PORT || process.env.MYSQL_PORT || '3306'),
    user:     process.env.MYSQLUSER || process.env.MYSQL_ADDON_USER || process.env.MYSQL_USER || 'root',
    password: process.env.MYSQLPASSWORD || process.env.MYSQL_ADDON_PASSWORD || process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQLDATABASE || process.env.MYSQL_ADDON_DB || process.env.MYSQL_DATABASE || 'railway',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0
  };
  console.log('✅ Kết nối MySQL qua biến riêng lẻ');
  console.log(`   Host: ${poolConfig.host}:${poolConfig.port}`);
  console.log(`   Database: ${poolConfig.database}`);
}

const pool = mysql.createPool(poolConfig);

// Test connection
pool.getConnection()
  .then(conn => {
    console.log('✅ MySQL connection test successful');
    conn.release();
  })
  .catch(err => {
    console.error('❌ MySQL connection failed:', err.message);
  });

// ═══════════════════════════════════════════════════════════════════════════
// KHỞI TẠO DATABASE
// ═══════════════════════════════════════════════════════════════════════════

async function initDB() {
  const conn = await pool.getConnection();
  try {
    console.log('🔄 Đang khởi tạo database tables...');
    
    // Channels table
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
    
    // Channel services table
    await conn.query(`
      CREATE TABLE IF NOT EXISTS channel_services (
        id INT AUTO_INCREMENT PRIMARY KEY,
        channel_id VARCHAR(64) NOT NULL,
        service_id VARCHAR(64) NOT NULL,
        quantity INT NOT NULL,
        FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    
    // Processed videos table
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
    
    // Video orders table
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
    
    // Logs table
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
    
    // Config table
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

// ═══════════════════════════════════════════════════════════════════════════
// CONFIG FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

async function getConfig(key) {
  try {
    const [rows] = await pool.query('SELECT value FROM `config` WHERE `key` = ?', [key]);
    return rows.length > 0 ? rows[0].value : null;
  } catch (error) {
    console.error('getConfig error:', error.message);
    return null;
  }
}

async function setConfig(key, value) {
  try {
    await pool.query(
      'INSERT INTO `config` (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = ?',
      [key, value, value]
    );
  } catch (error) {
    console.error('setConfig error:', error.message);
    throw error;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// CHANNEL FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

async function getAllChannels() {
  try {
    const [rows] = await pool.query('SELECT * FROM channels ORDER BY created_at DESC');
    return rows;
  } catch (error) {
    console.error('getAllChannels error:', error.message);
    return [];
  }
}

async function getChannel(id) {
  try {
    const [rows] = await pool.query('SELECT * FROM channels WHERE id = ?', [id]);
    return rows[0] || null;
  } catch (error) {
    console.error('getChannel error:', error.message);
    return null;
  }
}

async function addChannel(channel) {
  try {
    await pool.query(
      `INSERT INTO channels (id, name, schedule, content_type, is_running, last_video_id, last_checked)
       VALUES (?, ?, ?, ?, 0, NULL, NULL)`,
      [channel.id, channel.name, channel.schedule || '', channel.content_type || 'both']
    );
  } catch (error) {
    console.error('addChannel error:', error.message);
    throw error;
  }
}

async function updateChannel(id, data) {
  try {
    const fields = [];
    const values = [];
    
    if (data.name !== undefined)         { fields.push('name = ?');          values.push(data.name); }
    if (data.schedule !== undefined)      { fields.push('schedule = ?');      values.push(data.schedule); }
    if (data.content_type !== undefined)  { fields.push('content_type = ?');  values.push(data.content_type); }
    if (data.is_running !== undefined)    { fields.push('is_running = ?');    values.push(data.is_running ? 1 : 0); }
    if (data.last_video_id !== undefined) { fields.push('last_video_id = ?'); values.push(data.last_video_id); }
    if (data.last_checked !== undefined)  { fields.push('last_checked = ?');  values.push(data.last_checked); }
    
    if (fields.length === 0) return;
    
    values.push(id);
    await pool.query(`UPDATE channels SET ${fields.join(', ')} WHERE id = ?`, values);
  } catch (error) {
    console.error('updateChannel error:', error.message);
    throw error;
  }
}

async function deleteChannel(id) {
  try {
    await pool.query('DELETE FROM channels WHERE id = ?', [id]);
  } catch (error) {
    console.error('deleteChannel error:', error.message);
    throw error;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// CHANNEL SERVICES FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

async function getChannelServices(channelId) {
  try {
    const [rows] = await pool.query('SELECT * FROM channel_services WHERE channel_id = ?', [channelId]);
    return rows;
  } catch (error) {
    console.error('getChannelServices error:', error.message);
    return [];
  }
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
  } catch (error) {
    await conn.rollback();
    console.error('setChannelServices error:', error.message);
    throw error;
  } finally {
    conn.release();
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// PROCESSED VIDEOS FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

async function getProcessedVideo(channelId, videoId) {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM processed_videos WHERE channel_id = ? AND video_id = ?',
      [channelId, videoId]
    );
    return rows[0] || null;
  } catch (error) {
    console.error('getProcessedVideo error:', error.message);
    return null;
  }
}

async function addProcessedVideo(channelId, videoId, title, url, isLivestream = false) {
  try {
    const [result] = await pool.query(
      `INSERT INTO processed_videos (channel_id, video_id, video_title, video_url, is_livestream)
       VALUES (?, ?, ?, ?, ?)`,
      [channelId, videoId, title, url, isLivestream ? 1 : 0]
    );
    return result.insertId;
  } catch (error) {
    console.error('addProcessedVideo error:', error.message);
    throw error;
  }
}

async function getChannelProcessedVideos(channelId) {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM processed_videos WHERE channel_id = ? ORDER BY processed_at DESC',
      [channelId]
    );
    return rows;
  } catch (error) {
    console.error('getChannelProcessedVideos error:', error.message);
    return [];
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// VIDEO ORDERS FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

async function addVideoOrder(processedVideoId, serviceId, orderId, quantity) {
  try {
    await pool.query(
      'INSERT INTO video_orders (processed_video_id, service_id, order_id, quantity) VALUES (?, ?, ?, ?)',
      [processedVideoId, serviceId, orderId, quantity]
    );
  } catch (error) {
    console.error('addVideoOrder error:', error.message);
    throw error;
  }
}

async function getVideoOrders(processedVideoId) {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM video_orders WHERE processed_video_id = ?',
      [processedVideoId]
    );
    return rows;
  } catch (error) {
    console.error('getVideoOrders error:', error.message);
    return [];
  }
}

async function hasServiceOrder(processedVideoId, serviceId) {
  try {
    const [rows] = await pool.query(
      'SELECT COUNT(*) as count FROM video_orders WHERE processed_video_id = ? AND service_id = ?',
      [processedVideoId, serviceId]
    );
    return rows[0].count > 0;
  } catch (error) {
    console.error('hasServiceOrder error:', error.message);
    return false;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// LOGS FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

async function addLog(message, type = 'info', channelId = null) {
  try {
    await pool.query(
      'INSERT INTO logs (channel_id, message, type) VALUES (?, ?, ?)',
      [channelId, message, type]
    );
  } catch (error) {
    console.error('addLog error:', error.message);
  }
}

async function getLogs(limit = 200) {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM logs ORDER BY created_at DESC LIMIT ?',
      [limit]
    );
    return rows;
  } catch (error) {
    console.error('getLogs error:', error.message);
    return [];
  }
}

async function clearLogs() {
  try {
    await pool.query('DELETE FROM logs');
  } catch (error) {
    console.error('clearLogs error:', error.message);
    throw error;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// STATS FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

async function getChannelStats(channelId) {
  try {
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
  } catch (error) {
    console.error('getChannelStats error:', error.message);
    return { videosProcessed: 0, ordersCreated: 0 };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// EXPORTS
// ═══════════════════════════════════════════════════════════════════════════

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
