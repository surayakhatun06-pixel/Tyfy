import {handler} from './fn.mjs';
for (const p of ['/.netlify/functions/api/keys/status','/api/keys/status','/.netlify/functions/api/scraper/status']) {
  const r = await handler({httpMethod:'GET',path:p,headers:{},queryStringParameters:{},body:null,isBase64Encoded:false},{});
  console.log(p, r.statusCode, r.body.slice(0,200));
}
process.exit(0);
