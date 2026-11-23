import ipaddr from 'ipaddr.js';

function normalizeIp(ip) {
  if (typeof ip !== 'string' || ip.length > 45 || !/^[0-9a-f:.]+$/i.test(ip)) return null;
  if (!ip.includes(':') && (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) || !ipaddr.IPv4.isValidFourPartDecimal(ip))) return null;
  try { return ipaddr.process(ip).toString(); } catch { return null; }
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/check') return new Response(null, {status:400});
    try {
      const {group, ip} = await request.json();
      const key = normalizeIp(ip);
      if (!['client', 'admin'].includes(group) || !key) return new Response(null, {status:503});
      const limiter = group === 'admin' ? env.ADMIN_LIMITER : env.CLIENT_LIMITER;
      if (typeof limiter?.limit !== 'function') return new Response(null, {status:503});
      const result = await limiter.limit({key});
      if (typeof result?.success !== 'boolean') return new Response(null, {status:503});
      return new Response(null, {status:result.success ? 204 : 429});
    } catch { return new Response(null, {status:503}); }
  }
};
