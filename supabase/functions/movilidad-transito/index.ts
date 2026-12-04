// Public traffic notices from the same official feed used by the private Site.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, x-device-token, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control":"no-store"
};
Deno.serve(async request => {
  if(request.method === "OPTIONS")return new Response(null,{status:204,headers:cors});
  if(request.method !== "GET")return new Response(null,{status:405,headers:cors});
  try {
    const source=await fetch("https://www.gencat.cat/transit/opendata/incidenciesRSS.xml",{signal:AbortSignal.timeout(9000)});
    if(!source.ok)throw Error();
    const xml=await source.text();
    if(!/<rss[\s>]/i.test(xml))throw Error();
    return new Response(xml,{headers:{...cors,"Content-Type":"text/plain; charset=utf-8"}});
  }catch{
    return Response.json({error:"El canal de Trànsit no está disponible. Puedes consultar la fuente oficial y registrar el aviso manualmente."},{status:503,headers:cors});
  }
});
