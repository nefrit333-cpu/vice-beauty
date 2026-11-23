const messages = {
  429: 'Слишком много запросов. Подождите немного и попробуйте снова.',
  503: 'Проверка запросов временно недоступна. Попробуйте позже.'
};

// Контракт внутреннего сервиса: 204 — разрешить, 429 — ограничить; все остальные ответы закрывают доступ.
export async function checkLimit(env, group, request) {
  if (!['admin', 'client'].includes(group) || typeof env.REQUEST_LIMITER?.fetch !== 'function') return 503;
  let timer;
  try {
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), 1500); });
    const response = await Promise.race([
      env.REQUEST_LIMITER.fetch(new Request('https://limiter.internal/check', {
        method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({group, ip:request?.headers.get('CF-Connecting-IP')})
      })), timeout
    ]);
    if (response?.status === 204) return 204;
    if (response?.status === 429) return 429;
    return 503;
  } catch { return 503; } finally { clearTimeout(timer); }
}

export async function limitResponse(env, group, request) {
  const status = await checkLimit(env, group, request);
  return status === 204 ? null : Response.json({error:messages[status]}, {status, headers:{'Cache-Control':'no-store', ...(status === 429 ? {'Retry-After':'60'} : {})}});
}
