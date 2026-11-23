// Локальная тестовая заглушка; не является облачным ограничителем.
export default {
  async fetch(request) {
    try {
      const {group} = await request.json();
      return new Response(null, {status: ['admin','client'].includes(group) ? 204 : 400});
    } catch { return new Response(null, {status:400}); }
  }
};
