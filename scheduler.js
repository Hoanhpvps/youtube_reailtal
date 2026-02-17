const db  = require('./database');
const api = require('./tutmxh-api');

const channelIntervals = {};

function getNowVN() {
  const now = new Date();
  return new Date(now.getTime() + 7 * 60 * 60 * 1000);
}

function parseSchedule(scheduleStr) {
  if (!scheduleStr) return [];
  return scheduleStr.split(',').map(t => t.trim()).filter(t => t).reduce((acc, timeStr) => {
    const match = timeStr.match(/^(\d{1,2}):(\d{2})$/);
    if (match) {
      const h = parseInt(match[1]), m = parseInt(match[2]);
      if (h >= 0 && h < 24 && m >= 0 && m < 60)
        acc.push({ hours: h, minutes: m, display: `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}` });
    }
    return acc;
  }, []);
}

function isScheduledTime(scheduleTimes) {
  const vn = getNowVN();
  return scheduleTimes.some(t => t.hours === vn.getUTCHours() && t.minutes === vn.getUTCMinutes());
}

async function checkChannel(channelId) {
  const channel = await db.getChannel(channelId);
  if (!channel || !channel.is_running) return;

  const apiKey = await db.getConfig('api_key');
  if (!apiKey) {
    await db.addLog('API Key chưa được cấu hình', 'error', channelId);
    return;
  }

  try {
    const nowVN  = getNowVN();
    const timeStr = `${String(nowVN.getUTCHours()).padStart(2,'0')}:${String(nowVN.getUTCMinutes()).padStart(2,'0')} (VN)`;
    await db.addLog(`🔍 Kiểm tra video mới lúc ${timeStr}...`, 'info', channelId);

    const latestVideo = await api.fetchLatestVideo(channelId);
    if (!latestVideo) {
      await db.addLog('⚠️ Không tìm thấy video trong RSS feed', 'warning', channelId);
      await db.updateChannel(channelId, { last_checked: new Date().toISOString() });
      return;
    }

    await db.addLog(`📺 Tìm thấy: ${latestVideo.title}`, 'info', channelId);
    await db.addLog(`🔗 URL: ${latestVideo.url}`, 'info', channelId);

    // Kiểm tra livestream
    let isLivestream = false;
    if (process.env.YOUTUBE_API_KEY) {
      const lsInfo = await api.checkIfLivestream(latestVideo.videoId);
      if (lsInfo) {
        isLivestream = lsInfo.isLivestream;
        if (isLivestream) {
          const statusText = lsInfo.status === 'live' ? '🔴 ĐANG LIVE' : lsInfo.status === 'upcoming' ? '📅 SẮP LIVE' : '🎥 Livestream';
          await db.addLog(statusText, 'success', channelId);
        } else {
          await db.addLog('📹 Video thường', 'info', channelId);
        }
      }
    }

    // Lọc loại nội dung
    const contentType = channel.content_type || 'both';
    if (contentType === 'video_only' && isLivestream) {
      await db.addLog('⭕ Bỏ qua - Kênh chỉ xử lý video thường', 'info', channelId);
      await db.updateChannel(channelId, { last_video_id: latestVideo.videoId, last_checked: new Date().toISOString() });
      return;
    }
    if (contentType === 'livestream_only' && !isLivestream) {
      await db.addLog('⭕ Bỏ qua - Kênh chỉ xử lý livestream', 'info', channelId);
      await db.updateChannel(channelId, { last_video_id: latestVideo.videoId, last_checked: new Date().toISOString() });
      return;
    }

    // Kiểm tra video mới
    const isNewVideo = channel.last_video_id !== latestVideo.videoId;
    const existingProcessed = await db.getProcessedVideo(channelId, latestVideo.videoId);

    await db.updateChannel(channelId, { last_video_id: latestVideo.videoId, last_checked: new Date().toISOString() });

    if (!isNewVideo || existingProcessed) {
      if (existingProcessed) {
        const existingOrders = await db.getVideoOrders(existingProcessed.id);
        if (existingOrders.length > 0) {
          await db.addLog(`⭕ Video đã được đặt đơn trước đó (${existingOrders.length} đơn) - Bỏ qua`, 'info', channelId);
          return;
        }
        await db.addLog('🔄 Video đã biết nhưng chưa có đơn, tiếp tục xử lý...', 'info', channelId);
      } else {
        await db.addLog('ℹ️ Không có video mới, đang chờ...', 'info', channelId);
        return;
      }
    }

    await db.addLog('🆕 VIDEO MỚI PHÁT HIỆN!', 'success', channelId);

    let processedVideo = existingProcessed || await db.getProcessedVideo(channelId, latestVideo.videoId);
    if (!processedVideo) {
      const pvId = await db.addProcessedVideo(channelId, latestVideo.videoId, latestVideo.title, latestVideo.url, isLivestream);
      processedVideo = { id: pvId };
    }

    const channelServices = await db.getChannelServices(channelId);
    if (!channelServices.length) {
      await db.addLog('⚠️ Kênh chưa có dịch vụ nào được chọn', 'warning', channelId);
      return;
    }

    const servicesJson = await db.getConfig('services');
    const allServices  = servicesJson ? JSON.parse(servicesJson) : [];
    let orderedCount   = 0;

    for (const sel of channelServices) {
      const service     = allServices.find(s => s.service == sel.service_id);
      const serviceName = service ? service.name : `Service #${sel.service_id}`;

      if (await db.hasServiceOrder(processedVideo.id, sel.service_id)) {
        await db.addLog(`⭕ Bỏ qua ${serviceName} - Đã mua`, 'info', channelId);
        continue;
      }

      await db.addLog(`📦 Tạo đơn: ${serviceName} (SL: ${sel.quantity})...`, 'info', channelId);
      try {
        const orderId = await api.createOrder(apiKey, latestVideo.url, sel.service_id, sel.quantity);
        if (orderId) {
          await db.addLog(`✅ Đơn #${orderId} - ${serviceName}`, 'success', channelId);
          await db.addVideoOrder(processedVideo.id, sel.service_id, orderId, sel.quantity);
          orderedCount++;
        }
      } catch (e) {
        await db.addLog(`❌ Lỗi tạo đơn ${serviceName}: ${e.message}`, 'error', channelId);
      }
      await new Promise(r => setTimeout(r, 2000));
    }

    if (orderedCount > 0) {
      await db.addLog(`✨ Hoàn thành ${orderedCount} đơn hàng`, 'success', channelId);
    } else {
      await db.addLog('⚠️ Không tạo được đơn hàng nào', 'warning', channelId);
    }
  } catch (e) {
    console.error(`Error checking channel ${channelId}:`, e);
    await db.addLog(`❌ Lỗi: ${e.message}`, 'error', channelId);
  }
}

function startChannelMonitoring(channelId) {
  stopChannelMonitoring(channelId);
  db.getChannel(channelId).then(async channel => {
    if (!channel) return;
    await db.addLog('🚀 Bắt đầu theo dõi kênh', 'success', channelId);
    const schedule = (channel.schedule || '').trim();

    if (schedule === '') {
      await db.addLog('⏰ Chế độ: Liên tục (mỗi 5 phút)', 'info', channelId);
      checkChannel(channelId);
      channelIntervals[channelId] = setInterval(() => checkChannel(channelId), 5 * 60 * 1000);
    } else {
      const scheduleTimes = parseSchedule(schedule);
      if (scheduleTimes.length > 0) {
        await db.addLog(`⏰ Chế độ: Theo lịch (${scheduleTimes.map(t => t.display).join(', ')})`, 'info', channelId);
        let lastCheckMinute = null;
        channelIntervals[channelId] = setInterval(() => {
          const now = new Date();
          const cur = `${now.getHours()}:${now.getMinutes()}`;
          if (lastCheckMinute === cur) return;
          if (isScheduledTime(scheduleTimes)) {
            lastCheckMinute = cur;
            checkChannel(channelId);
          }
        }, 10000);
      } else {
        await db.addLog('⚠️ Lịch không hợp lệ, chuyển sang chế độ liên tục', 'warning', channelId);
        checkChannel(channelId);
        channelIntervals[channelId] = setInterval(() => checkChannel(channelId), 5 * 60 * 1000);
      }
    }
  });
}

function stopChannelMonitoring(channelId) {
  if (channelIntervals[channelId]) {
    clearInterval(channelIntervals[channelId]);
    delete channelIntervals[channelId];
    db.addLog('⏹ Đã dừng theo dõi kênh', 'info', channelId).catch(() => {});
  }
}

async function resumeAllChannels() {
  const channels = await db.getAllChannels();
  for (const ch of channels) {
    if (ch.is_running) {
      console.log(`▶️ Resuming: ${ch.name}`);
      startChannelMonitoring(ch.id);
    }
  }
}

module.exports = {
  checkChannel,
  startChannelMonitoring,
  stopChannelMonitoring,
  resumeAllChannels
};
