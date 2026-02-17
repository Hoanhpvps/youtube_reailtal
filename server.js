require('dotenv').config();
const express  = require('express');
const session  = require('express-session');
const path     = require('path');
const db       = require('./database');
const api      = require('./tutmxh-api');
const scheduler = require('./scheduler');

const app  = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.set('trust proxy', 1);

app.use(session({
  secret: process.env.SESSION_SECRET || 'default-secret-change-me-railway-2024',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure:   process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    httpOnly: true,
    maxAge:   24 * 60 * 60 * 1000
  }
}));

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

function requireAuth(req, res, next) {
  if (req.session.authenticated) return next();
  res.redirect('/login');
}

// ═══════════════════════════════════════════════════════════════════════════
// AUTH ROUTES
// ═══════════════════════════════════════════════════════════════════════════
app.get('/login', (req, res) => {
  if (req.session.authenticated) return res.redirect('/');
  res.render('login', { error: null });
});

app.post('/login', (req, res) => {
  const { username, password } = req.body;
  if (username === process.env.ADMIN_USERNAME && password === process.env.ADMIN_PASSWORD) {
    req.session.authenticated = true;
    return res.redirect('/');
  }
  res.render('login', { error: 'Tên đăng nhập hoặc mật khẩu không đúng' });
});

app.get('/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/login');
});

// ═══════════════════════════════════════════════════════════════════════════
// DASHBOARD
// ═══════════════════════════════════════════════════════════════════════════
app.get('/', requireAuth, async (req, res) => {
  try {
    const channels     = await db.getAllChannels();
    const apiKey       = await db.getConfig('api_key');
    const balance      = await db.getConfig('last_balance') || '0';
    const servicesJson = await db.getConfig('services');
    const services     = servicesJson ? JSON.parse(servicesJson) : [];

    const channelsWithData = await Promise.all(channels.map(async ch => {
      const [channelServices, stats, processedVideos] = await Promise.all([
        db.getChannelServices(ch.id),
        db.getChannelStats(ch.id),
        db.getChannelProcessedVideos(ch.id)
      ]);
      return { ...ch, services: channelServices, stats, videosCount: processedVideos.length };
    }));

    res.render('dashboard', {
      channels: channelsWithData,
      allServices: services,
      apiKey: apiKey || '',
      balance,
      totalChannels:   channels.length,
      runningChannels: channels.filter(c => c.is_running).length
    });
  } catch (e) {
    console.error('Dashboard error:', e);
    res.status(500).send('Server error: ' + e.message);
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// API ROUTES
// ═══════════════════════════════════════════════════════════════════════════
app.post('/api/set-api-key', requireAuth, async (req, res) => {
  const { apiKey } = req.body;
  if (!apiKey) return res.json({ success: false, error: 'API Key không được để trống' });
  try {
    const balance = await api.checkBalance(apiKey);
    await db.setConfig('api_key', apiKey);
    await db.addLog(`✅ Đã cập nhật API Key - Số dư: $${balance}`, 'success');
    await api.getServices(apiKey);
    res.json({ success: true, balance });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

app.get('/api/balance', requireAuth, async (req, res) => {
  const apiKey = await db.getConfig('api_key');
  if (!apiKey) return res.json({ success: false, error: 'API Key chưa được cấu hình' });
  try {
    const balance = await api.checkBalance(apiKey);
    res.json({ success: true, balance });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

app.post('/api/load-services', requireAuth, async (req, res) => {
  const apiKey = await db.getConfig('api_key');
  if (!apiKey) return res.json({ success: false, error: 'API Key chưa được cấu hình' });
  const services = await api.getServices(apiKey);
  res.json({ success: true, count: services.length });
});

app.post('/api/channels', requireAuth, async (req, res) => {
  const { id, name, schedule, services, contentType } = req.body;
  if (!id || !name) return res.json({ success: false, error: 'Channel ID và tên không được để trống' });
  if (!services || !services.length) return res.json({ success: false, error: 'Vui lòng chọn ít nhất một dịch vụ' });
  if (await db.getChannel(id)) return res.json({ success: false, error: 'Kênh đã tồn tại' });
  try {
    await db.addChannel({ id, name, schedule: schedule || '', content_type: contentType || 'both' });
    await db.setChannelServices(id, services);
    await db.addLog(`✅ Đã thêm kênh: ${name}`, 'success');
    res.json({ success: true });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

app.put('/api/channels/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { name, schedule, services, contentType } = req.body;
  const channel = await db.getChannel(id);
  if (!channel) return res.json({ success: false, error: 'Kênh không tồn tại' });
  try {
    await db.updateChannel(id, { name, schedule, content_type: contentType });
    if (services) await db.setChannelServices(id, services);
    if (channel.is_running) {
      scheduler.stopChannelMonitoring(id);
      scheduler.startChannelMonitoring(id);
    }
    await db.addLog(`✅ Đã cập nhật kênh: ${name}`, 'success', id);
    res.json({ success: true });
  } catch (e) {
    res.json({ success: false, error: e.message });
  }
});

app.delete('/api/channels/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const channel = await db.getChannel(id);
  if (!channel) return res.json({ success: false, error: 'Kênh không tồn tại' });
  scheduler.stopChannelMonitoring(id);
  await db.deleteChannel(id);
  await db.addLog(`🗑️ Đã xóa kênh: ${channel.name}`, 'info');
  res.json({ success: true });
});

app.post('/api/channels/:id/start', requireAuth, async (req, res) => {
  const { id } = req.params;
  if (!await db.getChannel(id)) return res.json({ success: false, error: 'Kênh không tồn tại' });
  await db.updateChannel(id, { is_running: 1 });
  scheduler.startChannelMonitoring(id);
  res.json({ success: true });
});

app.post('/api/channels/:id/stop', requireAuth, async (req, res) => {
  const { id } = req.params;
  if (!await db.getChannel(id)) return res.json({ success: false, error: 'Kênh không tồn tại' });
  await db.updateChannel(id, { is_running: 0 });
  scheduler.stopChannelMonitoring(id);
  res.json({ success: true });
});

app.post('/api/channels/start-all', requireAuth, async (req, res) => {
  const channels = await db.getAllChannels();
  for (const ch of channels) {
    await db.updateChannel(ch.id, { is_running: 1 });
    scheduler.startChannelMonitoring(ch.id);
  }
  res.json({ success: true, count: channels.length });
});

app.post('/api/channels/stop-all', requireAuth, async (req, res) => {
  const channels = await db.getAllChannels();
  for (const ch of channels) {
    await db.updateChannel(ch.id, { is_running: 0 });
    scheduler.stopChannelMonitoring(ch.id);
  }
  res.json({ success: true });
});

app.get('/api/logs', requireAuth, async (req, res) => {
  const logs = await db.getLogs(200);
  res.json({ success: true, logs });
});

app.delete('/api/logs', requireAuth, async (req, res) => {
  await db.clearLogs();
  res.json({ success: true });
});

app.get('/api/channels/:id/history', requireAuth, async (req, res) => {
  const videos = await db.getChannelProcessedVideos(req.params.id);
  const videosWithOrders = await Promise.all(
    videos.map(async v => ({ ...v, orders: await db.getVideoOrders(v.id) }))
  );
  res.json({ success: true, videos: videosWithOrders });
});

// Health check endpoint (cho Railway health checks)
app.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));
app.get('/ping', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// ═══════════════════════════════════════════════════════════════════════════
// START SERVER
// ═══════════════════════════════════════════════════════════════════════════
const { initDB } = require('./database');

async function startServer() {
  try {
    console.log('🔄 Khởi động server...');
    
    // Kiểm tra biến môi trường quan trọng
    if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) {
      console.warn('⚠️ CẢNH BÁO: ADMIN_USERNAME hoặc ADMIN_PASSWORD chưa được set!');
      console.warn('⚠️ Sử dụng giá trị mặc định - không an toàn cho production!');
    }
    
    if (!process.env.DATABASE_URL && !process.env.MYSQL_ADDON_HOST) {
      console.error('❌ LỖI: Không tìm thấy DATABASE_URL hoặc MYSQL_ADDON_HOST');
      console.error('❌ Vui lòng cấu hình MySQL trên Railway!');
      process.exit(1);
    }
    
    await initDB();
    
    app.listen(PORT, async () => {
      console.log(`✅ Server đang chạy trên port ${PORT}`);
      console.log(`🔗 URL: http://localhost:${PORT}`);
      console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
      
      await scheduler.resumeAllChannels();
      await db.addLog('✅ Hệ thống đã khởi động', 'success');
    });
  } catch (err) {
    console.error('❌ Lỗi khởi động server:', err);
    process.exit(1);
  }
}

startServer();

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('⏹ Nhận tín hiệu SIGTERM - đang tắt server...');
  await db.addLog('⏹ Hệ thống đang tắt', 'info').catch(() => {});
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('⏹ Nhận tín hiệu SIGINT - đang tắt server...');
  await db.addLog('⏹ Hệ thống đang tắt', 'info').catch(() => {});
  process.exit(0);
});
