const fetch = require('node-fetch');
const { URLSearchParams } = require('url');
const { parseStringPromise } = require('xml2js');
const { google } = require('googleapis');
const db = require('./database');

const API_URL = 'https://tutmxh.com/api/v2';

let youtube = null;
if (process.env.YOUTUBE_API_KEY) {
  youtube = google.youtube({ version: 'v3', auth: process.env.YOUTUBE_API_KEY });
}

async function callAPI(params) {
  const formData = new URLSearchParams();
  for (const key in params) formData.append(key, params[key]);
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formData.toString()
  });
  if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
  return await response.json();
}

async function checkBalance(apiKey) {
  const data = await callAPI({ key: apiKey, action: 'balance' });
  if (data.error) throw new Error(data.error);
  if (data.balance !== undefined) {
    await db.setConfig('last_balance', data.balance.toString());
    return parseFloat(data.balance);
  }
  throw new Error('Phản hồi API không hợp lệ: ' + JSON.stringify(data));
}

async function getServices(apiKey) {
  try {
    const data = await callAPI({ key: apiKey, action: 'services' });
    if (Array.isArray(data)) {
      const youtubeServices = data.filter(s =>
        s.category && s.category.toLowerCase().includes('youtube')
      );
      await db.setConfig('services', JSON.stringify(youtubeServices));
      return youtubeServices;
    }
    return [];
  } catch (e) { console.error('Error loading services:', e); return []; }
}

async function createOrder(apiKey, link, serviceId, quantity) {
  const data = await callAPI({ key: apiKey, action: 'add', service: serviceId, link, quantity });
  if (data.order != null)  return data.order;
  if (data.orders != null) return data.orders;
  if (data.error) throw new Error(data.error);
  return null;
}

async function fetchLatestVideo(channelId) {
  try {
    const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
    const response = await fetch(rssUrl);
    const text = await response.text();
    const result = await parseStringPromise(text);
    if (!result.feed || !result.feed.entry || result.feed.entry.length === 0) return null;
    const entry = result.feed.entry[0];
    const videoId = entry['yt:videoId'][0];
    return {
      videoId,
      title: entry.title[0],
      url: `https://www.youtube.com/watch?v=${videoId}`,
      published: new Date(entry.published[0])
    };
  } catch (e) { console.error('Error fetching video:', e); return null; }
}

function isRecentVideo(publishedDate, maxMinutes = 15) {
  return (new Date() - publishedDate) / 1000 / 60 <= maxMinutes;
}

async function checkIfLivestream(videoId) {
  if (!youtube) return null;
  try {
    const response = await youtube.videos.list({
      part: 'snippet,liveStreamingDetails', id: videoId
    });
    if (!response.data.items?.length) return null;
    const video = response.data.items[0];
    const broadcastContent = video.snippet.liveBroadcastContent;
    return {
      isLivestream: broadcastContent === 'live' || broadcastContent === 'upcoming' || !!video.liveStreamingDetails,
      status: broadcastContent,
      scheduledStartTime: video.liveStreamingDetails?.scheduledStartTime || null,
      actualStartTime:    video.liveStreamingDetails?.actualStartTime    || null
    };
  } catch (e) { console.error('Error checking livestream:', e); return null; }
}

module.exports = {
  callAPI,
  checkBalance,
  getServices,
  createOrder,
  fetchLatestVideo,
  isRecentVideo,
  checkIfLivestream
};
