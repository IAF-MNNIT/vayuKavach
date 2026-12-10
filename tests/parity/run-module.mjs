import { analyzeModule } from '../.engine/generic.mjs';
import fs from 'fs';
const [,, schemaPath, sf, rf, now, group, days] = process.argv;
const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
const s = JSON.parse(fs.readFileSync(sf)), r = fs.existsSync(rf) ? JSON.parse(fs.readFileSync(rf)) : [];
process.stdout.write(JSON.stringify(analyzeModule(schema, s, r, { now: +now, group, days: +days }, '1.1.0')));
