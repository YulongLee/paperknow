import {DatabaseSync} from 'node:sqlite';
import {statSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {parseArgs} from 'node:util';
import {addReadingTermProducts} from '../backend/v1-commercial-launch.mjs';

const {values:{database:path,apply}}=parseArgs({options:{database:{type:'string'},apply:{type:'boolean',default:false}}});
if(!path||!isAbsolute(path)||!statSync(path).isFile())throw Error('需要指定现有数据库的绝对路径 --database');
const db=new DatabaseSync(path,{readOnly:!apply});
try{
 db.exec('PRAGMA busy_timeout=5000');
 const products=addReadingTermProducts(db,{apply});
 console.log(JSON.stringify({mode:apply?'applied':'preview',products},null,2));
}finally{db.close();}
