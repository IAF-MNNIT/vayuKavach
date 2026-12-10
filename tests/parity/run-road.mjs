import { analyze } from '../.engine/index.mjs';
import fs from 'fs';
const [,, sf, af, now, rank, days] = process.argv;
const s = JSON.parse(fs.readFileSync(sf)), a = JSON.parse(fs.readFileSync(af));
process.stdout.write(JSON.stringify(analyze(s, a, { now: +now, rankGroup: rank, days: +days })));
