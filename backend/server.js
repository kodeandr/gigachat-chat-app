const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const https = require('https');

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

// Отключаем проверку SSL сертификатов для API Сбера
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

// Создаем агент с отключенной проверкой сертификатов
const agent = new https.Agent({
  rejectUnauthorized: false
});

// Генерация UUID
function generateUUID() {
  return crypto.randomUUID();
}

// Получение токена доступа
async function getAccessToken(authorizationKey) {
  const rqUid = generateUUID();
  
  console.log('🔑 Запрос токена с ключом:', authorizationKey.substring(0, 10) + '...');
  
  try {
    const response = await fetch('https://ngw.devices.sberbank.ru:9443/api/v2/oauth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
        'RqUID': rqUid,
        'Authorization': `Basic ${authorizationKey}`,
      },
      body: 'scope=GIGACHAT_API_PERS',
      agent: agent, // Добавляем агент с отключенной проверкой
    });

    console.log('📡 Статус ответа токена:', response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.error('❌ Ошибка токена:', errorText);
      throw new Error(`Ошибка получения токена: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    console.log('✅ Токен получен, expires_at:', data.expires_at);
    return data.access_token;
  } catch (error) {
    console.error('❌ Ошибка получения токена:', error.message);
    throw error;
  }
}

// Обычный запрос (без streaming)
app.post('/api/chat', async (req, res) => {
  const { messages, credentials, model, temperature, topP, maxTokens } = req.body;

  console.log('📨 Получен запрос к /api/chat');
  console.log('📝 Модель:', model);
  console.log('💬 Количество сообщений:', messages?.length);
  console.log('🔑 Credentials (первые 10 символов):', credentials?.substring(0, 10) + '...');

  try {
    if (!credentials) {
      throw new Error('Отсутствуют credentials');
    }

    const token = await getAccessToken(credentials);

    const requestBody = {
      model: model || 'GigaChat',
      messages: messages,
      temperature: temperature || 0.7,
      top_p: topP || 0.9,
      max_tokens: maxTokens || 2048,
      stream: false,
    };

    console.log('🚀 Отправка запроса к GigaChat API...');

    const response = await fetch('https://gigachat.devices.sberbank.ru/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(requestBody),
      agent: agent,
    });

    console.log('📡 Статус ответа GigaChat:', response.status);

    const data = await response.json();

    if (!response.ok) {
      console.error('❌ Ошибка GigaChat API:', data);
      return res.status(response.status).json({ 
        error: data.message || data.detail || 'Ошибка API GigaChat',
        details: data 
      });
    }

    console.log('✅ Ответ получен от GigaChat');
    res.json(data);
  } catch (error) {
    console.error('❌ Ошибка запроса к API:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Streaming запрос (SSE)
app.post('/api/chat/stream', async (req, res) => {
  const { messages, credentials, model, temperature, topP, maxTokens } = req.body;

  console.log('📨 Получен streaming запрос к /api/chat/stream');
  console.log('🔑 Credentials (первые 10 символов):', credentials?.substring(0, 10) + '...');

  try {
    if (!credentials) {
      throw new Error('Отсутствуют credentials');
    }

    const token = await getAccessToken(credentials);

    const requestBody = {
      model: model || 'GigaChat',
      messages: messages,
      temperature: temperature || 0.7,
      top_p: topP || 0.9,
      max_tokens: maxTokens || 2048,
      stream: true,
    };

    console.log('🚀 Отправка streaming запроса к GigaChat API...');

    const response = await fetch('https://gigachat.devices.sberbank.ru/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(requestBody),
      agent: agent,
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error('❌ Ошибка API:', errorData);
      return res.status(response.status).json({ error: errorData.message || 'Ошибка API' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    // Обработка streaming ответа
    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        
        const chunk = decoder.decode(value);
        res.write(chunk);
      }
      console.log('✅ Streaming завершен');
      res.end();
    } catch (streamError) {
      console.error('❌ Ошибка в streaming:', streamError);
      res.end();
    }
  } catch (error) {
    console.error('❌ Ошибка streaming запроса:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Тестовый эндпоинт для проверки работы бэкенда
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Бэкенд работает' });
});

app.listen(PORT, () => {
  console.log(`🚀 Proxy server running on http://localhost:${PORT}`);
  console.log(`📡 Ожидание запросов от фронтенда...`);
  console.log(`🧪 Тестовый эндпоинт: http://localhost:${PORT}/api/health`);
  console.log(`⚠️  SSL проверка отключена для API Сбера`);
});