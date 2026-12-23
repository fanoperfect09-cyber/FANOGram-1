// FANOGram : ping quotidien (cron Vercel, voir vercel.json). Une requête à la base suffit à la garder « active »
// sur l'offre gratuite de Supabase (sinon le projet est mis en pause après environ une semaine sans activité).
// La clé ci-dessous est la clé publique de l'application (la même que dans config.js) : elle n'ouvre aucun droit.
module.exports = async (req, res) => {
  try {
    const r = await fetch('https://fxprwvmhloiabgvrmoqu.supabase.co/rest/v1/rpc/keepalive', {
      method: 'POST', headers: { apikey: 'sb_publishable_z8ZvDDTvzNm4YSY_b7LucA_lWeZdnep', 'Content-Type': 'application/json' }, body: '{}'
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: r.ok, status: r.status });
  } catch (e) {
    res.status(200).json({ ok: false });
  }
};
