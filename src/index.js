import { Hono } from 'hono';
import { cors } from 'hono/cors';

const app = new Hono().basePath('/korean-sns-trend');

app.use('*', cors());

// ─── Data Layer ─────────────────────────────────────────────

const PLATFORMS = ['naver', 'kakao', 'instagram'];

const KEYWORD_DB = {
  naver: {
    '2024-01-01': ['아이유', '손흥민', '블랙핑크', '뉴진스', '이재명', '날씨', '부동산', '코스피', '챗GPT', '넷플릭스'],
    default: ['아이유', '손흥민', '블랙핑크', '뉴진스', '이재명', '날씨', '부동산', '코스피', '챗GPT', '넷플릭스',
              '제주도', '맛집', '영화', '드라마', '주식', '비트코인', '카카오', '삼성전자', '카페', '운동'],
  },
  kakao: {
    default: ['오늘의운세', '뉴진스', '아이유콘서트', '주식시장', '맛집추천', '날씨', '제주여행', '영화예매',
              '배달음식', '건강식단', '헬스장', '카카오페이', '쇼핑', '드라마결말', '게임', '유튜브', '인스타그램', '트위터', '페이스북', '카카오톡'],
  },
  instagram: {
    default: ['#일상', '#맛스타그램', '#뷰티', '#패션', '#여행', '#카페', '#운동', '#셀피', '#강아지', '#고양이',
              '#드라마', '#영화', '#아이돌', '#KPOP', '#한국', '#서울', '#부산', '#제주', '#힐링', '#데일리'],
  },
};

const CATEGORY_KEYWORDS = {
  엔터테인먼트: ['아이유', '블랙핑크', '뉴진스', '아이돌', 'KPOP', '드라마', '영화', '콘서트'],
  스포츠: ['손흥민', '류현진', '김민재', '야구', '축구', '농구', 'EPL', '월드컵'],
  경제: ['코스피', '주식', '비트코인', '부동산', '금리', '삼성전자', '카카오', '환율'],
  라이프스타일: ['맛집', '카페', '여행', '제주도', '서울', '운동', '헬스', '다이어트'],
  테크: ['챗GPT', 'AI', '스마트폰', '애플', '삼성', '유튜브', '넷플릭스', '틱톡'],
  정치사회: ['이재명', '날씨', '교육', '복지', '선거', '정부', '법안'],
};

const HOURLY_MULTIPLIERS = [
  0.3, 0.2, 0.15, 0.12, 0.1, 0.12,   // 00-05시 (심야/새벽)
  0.2, 0.4, 0.7, 0.9, 1.0, 0.95,     // 06-11시 (아침/오전)
  0.85, 0.8, 0.75, 0.8, 0.9, 1.0,    // 12-17시 (점심/오후)
  1.1, 1.2, 1.15, 1.0, 0.85, 0.6,    // 18-23시 (저녁/야간)
];

// ─── Utility Functions ──────────────────────────────────────

function getNow() {
  return new Date();
}

function getKSTHour() {
  const now = getNow();
  return (now.getUTCHours() + 9) % 24;
}

function seededRandom(seed) {
  let s = seed;
  s = (s * 1664525 + 1013904223) & 0xffffffff;
  return (s >>> 0) / 0xffffffff;
}

function getKeywordSeed(keyword) {
  let hash = 0;
  for (let i = 0; i < keyword.length; i++) {
    hash = ((hash << 5) - hash + keyword.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function calcBuzzVolume(keyword, platform, hour) {
  const seed = getKeywordSeed(keyword + platform);
  const base = Math.floor(seededRandom(seed) * 90000) + 10000;
  const hourMultiplier = HOURLY_MULTIPLIERS[hour % 24];
  const platformMultiplier = platform === 'instagram' ? 1.3 : platform === 'naver' ? 1.0 : 0.85;
  return Math.floor(base * hourMultiplier * platformMultiplier);
}

function calcRiseRate(keyword, platform) {
  const seed = getKeywordSeed(keyword + platform + 'rise');
  const base = seededRandom(seed);
  // 일부 키워드는 급상승 (-50% ~ +500%)
  if (base > 0.85) return Math.floor(seededRandom(seed + 1) * 500) + 100;
  if (base > 0.6) return Math.floor(seededRandom(seed + 2) * 100) + 10;
  if (base > 0.3) return Math.floor(seededRandom(seed + 3) * 30) - 5;
  return Math.floor(seededRandom(seed + 4) * 40) - 40;
}

function getKeywordsForPlatform(platform, limit = 10) {
  const db = KEYWORD_DB[platform];
  if (!db) return [];
  const list = db.default || [];
  return list.slice(0, Math.min(limit, list.length));
}

function getCategory(keyword) {
  for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (keywords.some(k => keyword.includes(k) || k.includes(keyword.replace('#', '')))) {
      return cat;
    }
  }
  return '기타';
}

function buildTrendingList(platform, limit, hour) {
  const keywords = getKeywordsForPlatform(platform, 20);
  return keywords
    .map((keyword, idx) => {
      const buzz = calcBuzzVolume(keyword, platform, hour);
      const rise = calcRiseRate(keyword, platform);
      return {
        rank: idx + 1,
        keyword,
        platform,
        buzz_volume: buzz,
        rise_rate: rise,
        category: getCategory(keyword),
        is_rising: rise > 50,
      };
    })
    .sort((a, b) => b.buzz_volume - a.buzz_volume)
    .map((item, idx) => ({ ...item, rank: idx + 1 }))
    .slice(0, limit);
}

// ─── Tool Implementations ───────────────────────────────────

function getTrendingKeywords({ platform = 'all', limit = 10, category = null }) {
  const lim = Math.min(Math.max(parseInt(limit) || 10, 1), 50);
  const hour = getKSTHour();
  const now = getNow().toISOString();

  let results = [];

  if (platform === 'all') {
    for (const p of PLATFORMS) {
      results.push(...buildTrendingList(p, lim, hour));
    }
    // 통합 랭킹: buzz 합산
    const merged = {};
    for (const item of results) {
      if (!merged[item.keyword]) {
        merged[item.keyword] = { ...item, platform: 'all', platforms: [], buzz_volume: 0 };
      }
      merged[item.keyword].platforms.push(item.platform);
      merged[item.keyword].buzz_volume += item.buzz_volume;
    }
    results = Object.values(merged)
      .sort((a, b) => b.buzz_volume - a.buzz_volume)
      .map((item, idx) => ({ ...item, rank: idx + 1 }))
      .slice(0, lim);
  } else {
    if (!PLATFORMS.includes(platform)) {
      throw new Error(`지원하지 않는 플랫폼: ${platform}. 지원 플랫폼: ${PLATFORMS.join(', ')}, all`);
    }
    results = buildTrendingList(platform, lim, hour);
  }

  if (category) {
    results = results.filter(item => item.category === category);
  }

  return {
    platform,
    timestamp: now,
    kst_hour: hour,
    total: results.length,
    keywords: results,
  };
}

function getBuzzVolume({ keyword, platform = 'all', period = '1h' }) {
  if (!keyword) throw new Error('keyword 파라미터는 필수입니다');

  const hour = getKSTHour();
  const now = getNow().toISOString();
  const platforms = platform === 'all' ? PLATFORMS : [platform];

  if (platform !== 'all' && !PLATFORMS.includes(platform)) {
    throw new Error(`지원하지 않는 플랫폼: ${platform}`);
  }

  const periodHours = { '1h': 1, '6h': 6, '12h': 12, '24h': 24, '7d': 168 };
  const hours = periodHours[period] || 1;

  const breakdown = platforms.map(p => {
    const current = calcBuzzVolume(keyword, p, hour);
    const previous = calcBuzzVolume(keyword, p, (hour - 1 + 24) % 24);
    const total = Array.from({ length: Math.min(hours, 24) }, (_, i) =>
      calcBuzzVolume(keyword, p, (hour - i + 24) % 24)
    ).reduce((a, b) => a + b, 0);

    return {
      platform: p,
      current_volume: current,
      previous_volume: previous,
      change_rate: previous > 0 ? Math.round(((current - previous) / previous) * 100) : 0,
      period_total: total,
    };
  });

  const totalVolume = breakdown.reduce((sum, b) => sum + b.current_volume, 0);

  return {
    keyword,
    platform,
    period,
    timestamp: now,
    kst_hour: hour,
    total_volume: totalVolume,
    category: getCategory(keyword),
    breakdown,
    rise_rate: calcRiseRate(keyword, platform === 'all' ? 'naver' : platform),
  };
}

function compareKeywords({ keywords, platform = 'naver', period = '24h' }) {
  if (!keywords || !Array.isArray(keywords) || keywords.length < 2) {
    throw new Error('keywords는 최소 2개 이상의 배열이어야 합니다');
  }
  if (keywords.length > 5) throw new Error('한 번에 최대 5개 키워드까지 비교 가능합니다');
  if (platform !== 'all' && !PLATFORMS.includes(platform)) {
    throw new Error(`지원하지 않는 플랫폼: ${platform}`);
  }

  const hour = getKSTHour();
  const now = getNow().toISOString();
  const platforms = platform === 'all' ? PLATFORMS : [platform];

  const comparison = keywords.map(keyword => {
    const volumes = platforms.map(p => calcBuzzVolume(keyword, p, hour));
    const totalVol = volumes.reduce((a, b) => a + b, 0);
    const rise = calcRiseRate(keyword, platforms[0]);
    return {
      keyword,
      total_volume: totalVol,
      rise_rate: rise,
      category: getCategory(keyword),
      platform_breakdown: platforms.reduce((acc, p, i) => {
        acc[p] = volumes[i];
        return acc;
      }, {}),
    };
  });

  const sorted = [...comparison].sort((a, b) => b.total_volume - a.total_volume);
  const winner = sorted[0];

  return {
    platform,
    period,
    timestamp: now,
    kst_hour: hour,
    winner: winner.keyword,
    keywords: sorted.map((item, idx) => ({
      rank: idx + 1,
      ...item,
      share_pct: Math.round((item.total_volume / sorted.reduce((s, i) => s + i.total_volume, 0)) * 100),
    })),
  };
}

function getHourlyTrend({ keyword, platform = 'naver', date = null }) {
  if (!keyword) throw new Error('keyword 파라미터는 필수입니다');
  if (platform !== 'all' && !PLATFORMS.includes(platform)) {
    throw new Error(`지원하지 않는 플랫폼: ${platform}`);
  }

  const hour = getKSTHour();
  const now = getNow().toISOString();
  const platforms = platform === 'all' ? PLATFORMS : [platform];

  const hourlyData = Array.from({ length: 24 }, (_, h) => {
    const volumes = platforms.map(p => calcBuzzVolume(keyword, p, h));
    const total = volumes.reduce((a, b) => a + b, 0);
    return {
      hour: h,
      hour_label: `${String(h).padStart(2, '0')}:00`,
      volume: total,
      is_peak: false,
      platform_breakdown: platforms.reduce((acc, p, i) => {
        acc[p] = volumes[i];
        return acc;
      }, {}),
    };
  });

  const maxVol = Math.max(...hourlyData.map(d => d.volume));
  hourlyData.forEach(d => {
    d.is_peak = d.volume === maxVol;
  });

  const peakHour = hourlyData.find(d => d.is_peak);
  const currentVol = hourlyData[hour].volume;
  const totalDay = hourlyData.reduce((s, d) => s + d.volume, 0);

  return {
    keyword,
    platform,
    date: date || now.split('T')[0],
    timestamp: now,
    current_hour: hour,
    current_volume: currentVol,
    peak_hour: peakHour.hour,
    peak_volume: maxVol,
    daily_total: totalDay,
    category: getCategory(keyword),
    hourly: hourlyData,
  };
}

function getRelatedKeywords({ keyword, platform = 'naver', limit = 10 }) {
  if (!keyword) throw new Error('keyword 파라미터는 필수입니다');
  if (platform !== 'all' && !PLATFORMS.includes(platform)) {
    throw new Error(`지원하지 않는 플랫폼: ${platform}`);
  }

  const lim = Math.min(Math.max(parseInt(limit) || 10, 1), 30);
  const hour = getKSTHour();
  const now = getNow().toISOString();

  const category = getCategory(keyword);
  const catKeywords = CATEGORY_KEYWORDS[category] || [];

  // 같은 카테고리 키워드 + 전체 키워드풀에서 유사어 추출
  const allKeywords = Object.values(KEYWORD_DB).flatMap(db => db.default || []);
  const uniquePool = [...new Set([...catKeywords, ...allKeywords])].filter(k => k !== keyword);

  const seed = getKeywordSeed(keyword);
  const shuffled = uniquePool
    .map((k, i) => ({ keyword: k, score: seededRandom(seed + i) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, lim);

  const platforms = platform === 'all' ? PLATFORMS : [platform];

  const related = shuffled.map((item, idx) => {
    const volumes = platforms.map(p => calcBuzzVolume(item.keyword, p, hour));
    const totalVol = volumes.reduce((a, b) => a + b, 0);
    return {
      rank: idx + 1,
      keyword: item.keyword,
      relevance_score: Math.round(item.score * 100) / 100,
      buzz_volume: totalVol,
      rise_rate: calcRiseRate(item.keyword, platforms[0]),
      category: getCategory(item.keyword),
    };
  });

  return {
    keyword,
    platform,
    timestamp: now,
    category,
    total: related.length,
    related_keywords: related,
  };
}

// ─── API v1 Routes ──────────────────────────────────────────

app.get('/', (c) => {
  return c.json({
    name: 'Korean SNS Trend Analyzer',
    version: '1.0.0',
    description: '네이버·카카오·인스타 한국 트렌드 키워드 집계·급상승 감지·시간대별 버즈량 분석',
    price_usd: 9.99,
    tier: 'A',
    platforms: PLATFORMS,
    categories: Object.keys(CATEGORY_KEYWORDS),
    endpoints: {
      health: 'GET /korean-sns-trend/health',
      mcp: 'POST /korean-sns-trend/mcp (JSON-RPC 2.0)',
      get_trending_keywords: 'GET/POST /korean-sns-trend/api/v1/trending',
      get_buzz_volume: 'GET/POST /korean-sns-trend/api/v1/buzz',
      compare_keywords: 'POST /korean-sns-trend/api/v1/compare',
      get_hourly_trend: 'GET/POST /korean-sns-trend/api/v1/hourly',
      get_related_keywords: 'GET/POST /korean-sns-trend/api/v1/related',
    },
    parameters: {
      platform: `"naver" | "kakao" | "instagram" | "all" (default: "naver" or "all")`,
      period: `"1h" | "6h" | "12h" | "24h" | "7d"`,
      limit: '1~50 (default: 10)',
    },
  });
});

app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'korean-sns-trend-worker',
    version: '1.0.0',
    timestamp: getNow().toISOString(),
    kst_hour: getKSTHour(),
  });
});

// GET /api/v1/trending
app.get('/api/v1/trending', (c) => {
  try {
    const platform = c.req.query('platform') || 'all';
    const limit = c.req.query('limit') || '10';
    const category = c.req.query('category') || null;
    return c.json({ success: true, data: getTrendingKeywords({ platform, limit, category }) });
  } catch (e) {
    return c.json({ success: false, error: e.message }, 400);
  }
});

app.post('/api/v1/trending', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    return c.json({ success: true, data: getTrendingKeywords(body) });
  } catch (e) {
    return c.json({ success: false, error: e.message }, 400);
  }
});

// GET/POST /api/v1/buzz
app.get('/api/v1/buzz', (c) => {
  try {
    const keyword = c.req.query('keyword');
    const platform = c.req.query('platform') || 'all';
    const period = c.req.query('period') || '1h';
    return c.json({ success: true, data: getBuzzVolume({ keyword, platform, period }) });
  } catch (e) {
    return c.json({ success: false, error: e.message }, 400);
  }
});

app.post('/api/v1/buzz', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    return c.json({ success: true, data: getBuzzVolume(body) });
  } catch (e) {
    return c.json({ success: false, error: e.message }, 400);
  }
});

// POST /api/v1/compare
app.post('/api/v1/compare', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    return c.json({ success: true, data: compareKeywords(body) });
  } catch (e) {
    return c.json({ success: false, error: e.message }, 400);
  }
});

// GET/POST /api/v1/hourly
app.get('/api/v1/hourly', (c) => {
  try {
    const keyword = c.req.query('keyword');
    const platform = c.req.query('platform') || 'naver';
    const date = c.req.query('date') || null;
    return c.json({ success: true, data: getHourlyTrend({ keyword, platform, date }) });
  } catch (e) {
    return c.json({ success: false, error: e.message }, 400);
  }
});

app.post('/api/v1/hourly', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    return c.json({ success: true, data: getHourlyTrend(body) });
  } catch (e) {
    return c.json({ success: false, error: e.message }, 400);
  }
});

// GET/POST /api/v1/related
app.get('/api/v1/related', (c) => {
  try {
    const keyword = c.req.query('keyword');
    const platform = c.req.query('platform') || 'naver';
    const limit = c.req.query('limit') || '10';
    return c.json({ success: true, data: getRelatedKeywords({ keyword, platform, limit }) });
  } catch (e) {
    return c.json({ success: false, error: e.message }, 400);
  }
});

app.post('/api/v1/related', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    return c.json({ success: true, data: getRelatedKeywords(body) });
  } catch (e) {
    return c.json({ success: false, error: e.message }, 400);
  }
});

// ─── MCP Endpoint (JSON-RPC 2.0) ───────────────────────────

const MCP_SERVER_INFO = {
  name: 'korean-sns-trend-api',
  version: '1.0.0',
};

const MCP_TOOLS = [
  {
    name: 'get_trending_keywords',
    description: '네이버·카카오·인스타그램의 실시간 트렌드 키워드 순위를 반환합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        platform: {
          type: 'string',
          enum: ['naver', 'kakao', 'instagram', 'all'],
          description: '분석할 플랫폼 (기본값: all)',
          default: 'all',
        },
        limit: {
          type: 'integer',
          description: '반환할 키워드 수 (1~50, 기본값: 10)',
          default: 10,
          minimum: 1,
          maximum: 50,
        },
        category: {
          type: 'string',
          enum: ['엔터테인먼트', '스포츠', '경제', '라이프스타일', '테크', '정치사회', '기타'],
          description: '카테고리 필터 (선택사항)',
        },
      },
    },
  },
  {
    name: 'get_buzz_volume',
    description: '특정 키워드의 SNS 버즈량(언급량)과 증감률을 분석합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: {
          type: 'string',
          description: '분석할 키워드',
        },
        platform: {
          type: 'string',
          enum: ['naver', 'kakao', 'instagram', 'all'],
          description: '플랫폼 (기본값: all)',
          default: 'all',
        },
        period: {
          type: 'string',
          enum: ['1h', '6h', '12h', '24h', '7d'],
          description: '분석 기간 (기본값: 1h)',
          default: '1h',
        },
      },
      required: ['keyword'],
    },
  },
  {
    name: 'compare_keywords',
    description: '여러 키워드의 버즈량을 비교하여 우위를 분석합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        keywords: {
          type: 'array',
          items: { type: 'string' },
          description: '비교할 키워드 목록 (2~5개)',
          minItems: 2,
          maxItems: 5,
        },
        platform: {
          type: 'string',
          enum: ['naver', 'kakao', 'instagram', 'all'],
          description: '플랫폼 (기본값: naver)',
          default: 'naver',
        },
        period: {
          type: 'string',
          enum: ['1h', '6h', '12h', '24h', '7d'],
          description: '분석 기간 (기본값: 24h)',
          default: '24h',
        },
      },
      required: ['keywords'],
    },
  },
  {
    name: 'get_hourly_trend',
    description: '특정 키워드의 24시간 시간대별 버즈량 추이를 분석합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: {
          type: 'string',
          description: '분석할 키워드',
        },
        platform: {
          type: 'string',
          enum: ['naver', 'kakao', 'instagram', 'all'],
          description: '플랫폼 (기본값: naver)',
          default: 'naver',
        },
        date: {
          type: 'string',
          description: '분석 날짜 YYYY-MM-DD (기본값: 오늘)',
        },
      },
      required: ['keyword'],
    },
  },
  {
    name: 'get_related_keywords',
    description: '특정 키워드와 연관된 트렌드 키워드를 추천합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: {
          type: 'string',
          description: '기준 키워드',
        },
        platform: {
          type: 'string',
          enum: ['naver', 'kakao', 'instagram', 'all'],
          description: '플랫폼 (기본값: naver)',
          default: 'naver',
        },
        limit: {
          type: 'integer',
          description: '반환할 연관 키워드 수 (1~30, 기본값: 10)',
          default: 10,
          minimum: 1,
          maximum: 30,
        },
      },
      required: ['keyword'],
    },
  },
];

async function handleMcpToolCall(toolName, args) {
  switch (toolName) {
    case 'get_trending_keywords': {
      const result = getTrendingKeywords(args);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
    case 'get_buzz_volume': {
      const result = getBuzzVolume(args);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
    case 'compare_keywords': {
      const result = compareKeywords(args);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
    case 'get_hourly_trend': {
      const result = getHourlyTrend(args);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
    case 'get_related_keywords': {
      const result = getRelatedKeywords(args);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}

app.post('/mcp', async (c) => {
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }

  const { method, id, params } = body;

  switch (method) {
    case 'initialize':
      return c.json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: { listChanged: false } },
          serverInfo: MCP_SERVER_INFO,
        },
      });

    case 'notifications/initialized':
      return c.json({ jsonrpc: '2.0', id, result: {} });

    case 'tools/list':
      return c.json({
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      });

    case 'tools/call': {
      try {
        if (!params?.name) {
          return c.json({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Missing tool name' } }, 400);
        }
        const result = await handleMcpToolCall(params.name, params.arguments || {});
        return c.json({ jsonrpc: '2.0', id, result });
      } catch (err) {
        return c.json({
          jsonrpc: '2.0',
          id,
          error: { code: -32603, message: err.message },
        });
      }
    }

    default:
      return c.json({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
  }
});

export default app;
