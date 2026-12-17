import {adminTaskSearch} from '../dist/admin-task-model.mjs';
import {readManualUrl,saveManualUrl} from './user-manual-settings.mjs';
import {createCreditCodeService} from './credit-code-service.mjs';
import {createAdminUserManagement} from './admin-user-management.mjs';
import {createAdminRevenue,readAdminSnapshot} from './admin-revenue.mjs';
import {createResearchImageSettings} from './research-image-settings.mjs';
import {randomUUID} from 'node:crypto';
import {aiReady,publicModelSettings} from './config.mjs';
import {paymentCatalog,savePaymentProduct} from './payment-settings.mjs';
import {productDelivery,commerceResourceServices} from './commerce-readiness.mjs';
import {createAgentSettings} from './agent-settings.mjs';
import {testAgentConnection} from './agent-runtime.mjs';

const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const identityJoins=`LEFT JOIN auth_identities ue ON ue.user_id=u.id AND ue.channel='email'
  LEFT JOIN auth_identities up ON up.user_id=u.id AND up.channel='phone'`;
const ownerFields="u.name AS user_name,COALESCE(ue.address,u.email) AS user_email,up.address AS user_phone";
const sharedSearch=['u.name','COALESCE(ue.address,u.email)','up.address'];
// The overview and its drill-down lists must count the same underlying records.
const waitingJobs=['preparing','queued'],activeJobs=['running','cancelling'],unresolvedFeedback=['open','processing'];
const statusIn=group=>`IN (${group.map(()=>'?').join(',')})`;
const definitions={
  users:{
    from:`users u ${identityJoins} LEFT JOIN user_management um ON um.user_id=u.id`,
    fields:`u.id,u.name,COALESCE(ue.address,u.email) AS email,up.address AS phone,u.role,u.created_at,COALESCE(um.status,'active') AS account_status,COALESCE(um.version,1) AS version,
      ue.verified_at AS email_verified_at,up.verified_at AS phone_verified_at,
      (SELECT count(*) FROM projects p WHERE p.user_id=u.id) AS project_count,
      (SELECT count(*) FROM jobs j WHERE j.user_id=u.id) AS job_count`,
    search:['u.id',...sharedSearch],status:'u.role',statuses:['user','admin'],order:'u.created_at DESC,u.id DESC',
  },
  jobs:{from:`jobs t JOIN users u ON u.id=t.user_id ${identityJoins}`,
    fields:`t.id,t.user_id,t.project_id,t.type,t.status,t.stage,t.error,t.result_id,t.attempt,t.created_at,t.updated_at,${ownerFields}`,
    statusGroups:{waiting:waitingJobs,active:activeJobs},
    search:['t.id','t.type',...sharedSearch],status:'t.status',statuses:[...waitingJobs,...activeJobs,'failed','completed','cancelled'],order:'t.created_at DESC,t.id DESC'},
  results:{from:`results t JOIN users u ON u.id=t.user_id ${identityJoins}`,
    fields:`t.id,t.user_id,t.project_id,t.job_id,t.type,t.title,t.created_at,${ownerFields}`,
    search:['t.id','t.title','t.type',...sharedSearch],statuses:[],order:'t.created_at DESC,t.id DESC'},
  feedback:{from:`feedback t JOIN users u ON u.id=t.user_id ${identityJoins} LEFT JOIN feedback_management m ON m.feedback_id=t.id`,
    fields:`t.id,t.user_id,t.category,t.body,t.created_at,COALESCE(m.status,'open') AS status,COALESCE(m.note,'') AS note,m.updated_at,m.updated_by,${ownerFields}`,
    statusGroups:{unresolved:unresolvedFeedback},
    search:['t.id','t.category','t.body',...sharedSearch],status:"COALESCE(m.status,'open')",statuses:[...unresolvedFeedback,'resolved'],order:'t.created_at DESC,t.id DESC'},
  orders:{from:`orders t JOIN users u ON u.id=t.user_id ${identityJoins} JOIN products p ON p.id=t.product_id`,
    fields:`t.id,t.user_id,t.product_id,t.status,t.created_at,COALESCE((SELECT title FROM payment_orders WHERE order_id=t.id),p.title) AS product_title,(SELECT out_trade_no FROM payment_orders WHERE order_id=t.id) AS out_trade_no,(SELECT paid_at FROM payment_orders WHERE order_id=t.id) AS paid_at,(SELECT amount_cents FROM payment_orders WHERE order_id=t.id) AS amount_cents,(SELECT provider FROM payment_orders WHERE order_id=t.id) AS provider,(SELECT provider_trade_no FROM payment_orders WHERE order_id=t.id) AS provider_trade_no,${ownerFields}`,
    search:['t.id','p.title','(SELECT out_trade_no FROM payment_orders WHERE order_id=t.id)','(SELECT provider_trade_no FROM payment_orders WHERE order_id=t.id)',...sharedSearch],status:'t.status',statuses:['pending','paid','cancelled','refunded','failed','closed','expired'],order:'t.created_at DESC,t.id DESC'},
  usage:{from:`usage t JOIN users u ON u.id=t.user_id ${identityJoins}`,
    fields:`t.id,t.user_id,t.job_id,t.provider,t.model,t.input_tokens,t.output_tokens,t.billable,t.created_at,${ownerFields}`,
    search:['t.id','t.job_id','t.provider','t.model',...sharedSearch],status:'t.billable',statuses:['billable','unbilled'],statusValue:value=>value==='billable'?1:0,order:'t.created_at DESC,t.id DESC'},
  audit:{from:`admin_audit t JOIN users u ON u.id=t.actor_id ${identityJoins}`,
    fields:`t.id,t.actor_id,t.action,t.target_type,t.target_id,t.detail,t.created_at,${ownerFields}`,
    search:['t.id','t.action','t.target_id',...sharedSearch],statuses:[],order:'t.created_at DESC,t.id DESC'},
};

function parameters(query,allowed){
  for(const key of query.keys())if(!allowed.includes(key)||query.getAll(key).length!==1)fail(400,'筛选参数不正确');
}
function positiveInteger(raw,fallback){
  if(raw===null||raw==='')return fallback;
  if(!/^[1-9]\d{0,6}$/.test(raw))fail(400,'分页参数不正确');
  return Number(raw);
}

export function createAdminAPI(db,worker,config,auth){
  const modelConfig=()=>config.getAI?config.getAI():config;
  const secrets=[config.aiKey,config.authCodeSecret,config.emailSMTPPassword,config.smsAccessKeySecret,config.ossAccessKeySecret,config.paymentConfigKey].filter(value=>typeof value==='string'&&value.length>=4);
  const redact=value=>{
    if(typeof value!=='string')return value;
    let result=value;
    for(const secret of secrets)result=result.split(secret).join('[已隐藏]');
    return result.replace(/Bearer\s+\S+/gi,'Bearer [已隐藏]');
  };
  const sanitize=item=>{
    const row={...item};
    for(const [key,value] of Object.entries(row))if(typeof value==='string')row[key]=redact(value);
    if('detail' in row){try{row.detail=JSON.parse(row.detail);}catch{row.detail={};}}
    return row;
  };
  const audit=(actor,action,targetType,targetId,detail)=>{
    db.prepare('INSERT INTO admin_audit(id,actor_id,action,target_type,target_id,detail,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(randomUUID(),actor.id,action,targetType,targetId,JSON.stringify(detail),new Date().toISOString());
  };
  const transaction=work=>{
    db.exec('BEGIN IMMEDIATE;');
    try{const result=work();db.exec('COMMIT;');return result;}
    catch(cause){db.exec('ROLLBACK;');throw cause;}
  };
  const userManagement=createAdminUserManagement(db,{billing:config.billing,audit,transaction});
  const revenue=createAdminRevenue(db);
  const creditCodes=config.creditCodes||createCreditCodeService(db,config);
  const agentSettings=config.agentSettings||createAgentSettings(db,config,{audit});
  const researchImageSettings=config.researchImageSettings||createResearchImageSettings(db,config,{audit});
  let agentTestRunning=false,agentTestAt=0;

  const taskTable=name=>Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
  const taskMetadata=()=>[(taskTable('writing_runs')?'(SELECT kind FROM writing_runs WHERE id=t.id)':'NULL')+' AS writing_kind',(taskTable('writing_runs')?'(SELECT operation FROM writing_runs WHERE id=t.id)':'NULL')+' AS writing_operation',(taskTable('tool_runs')?'(SELECT operation FROM tool_runs WHERE id=t.id)':'NULL')+' AS tool_operation'].join(',');
  function list(name,query){
    parameters(query,['page','pageSize','q','status',...(name==='users'?['accountStatus']:[])]);
    const spec=definitions[name];
    if(!spec)fail(404,'管理接口不存在');
    const page=positiveInteger(query.get('page'),1),pageSize=Math.min(positiveInteger(query.get('pageSize'),20),50);
    const search=(query.get('q')||'').trim(),status=query.get('status')||'',accountStatus=query.get('accountStatus')||'';
    const group=spec.statusGroups&&Object.hasOwn(spec.statusGroups,status)?spec.statusGroups[status]:null;
    if(search.length>100||status&&!group&&!spec.statuses.includes(status)||accountStatus&&!['active','banned'].includes(accountStatus))fail(400,'筛选参数不正确');
    const filters=[],values=[];
    if(search){
      const clauses=spec.search.map(column=>`instr(lower(COALESCE(CAST(${column} AS TEXT),'')),lower(?))>0`);
      values.push(...spec.search.map(()=>search));
      if(name==='jobs'){
        const matching=adminTaskSearch(search),add=(column,items)=>{if(items.length){clauses.push(`${column} IN (${items.map(()=>'?').join(',')})`);values.push(...items);}};
        add('t.type',matching.types);
        if(taskTable('writing_runs')){add('(SELECT kind FROM writing_runs WHERE id=t.id)',matching.kinds);add('(SELECT operation FROM writing_runs WHERE id=t.id)',matching.writingOperations);}
        if(taskTable('tool_runs'))add('(SELECT operation FROM tool_runs WHERE id=t.id)',matching.toolOperations);
      }
      filters.push('('+clauses.join(' OR ')+')');
    }
    if(group){
      filters.push(`${spec.status} ${statusIn(group)}`);
      values.push(...group);
    }else if(status){filters.push(`${spec.status}=?`);values.push(spec.statusValue?spec.statusValue(status):status);}
    if(accountStatus){filters.push("COALESCE(um.status,'active')=?");values.push(accountStatus);}
    const where=filters.length?' WHERE '+filters.join(' AND '):'';
    const total=db.prepare(`SELECT count(*) n FROM ${spec.from}${where}`).get(...values).n;
    const items=db.prepare(`SELECT ${spec.fields}${name==='jobs'?','+taskMetadata():''} FROM ${spec.from}${where} ORDER BY ${spec.order} LIMIT ? OFFSET ?`).all(...values,pageSize,(page-1)*pageSize).map(sanitize);
    return {items,total,page,pageSize};
  }

  function settings(){
    const available=auth.options();
    return {userManualUrl:readManualUrl(db),ai:publicModelSettings(modelConfig()),agent:agentSettings.public(),researchImages:researchImageSettings.public(),auth:{emailCode:available.emailCode,phoneCode:available.phoneCode},storage:{provider:config.storage?.provider||'local_server_sqlite'},payment:config.payments?.options().enabled||false};
  }

  function overview(query){
    parameters(query,['days']);
    const days=query.get('days')||'7';
    if(!['7','30','90'].includes(days))fail(400,'请选择最近 7、30 或 90 天');
    return readAdminSnapshot(db,()=>overviewData(Number(days)));
  }

  function overviewData(days){
    const receipts=revenue.overview(days);
    const count=table=>db.prepare(`SELECT count(*) n FROM ${table}`).get().n;
    const statusCounts=db.prepare('SELECT status,count(*) n FROM jobs GROUP BY status').all();
    const metrics={users:count('users'),projects:count('projects'),files:count('files'),storageBytes:db.prepare('SELECT COALESCE(sum(bytes),0) n FROM files').get().n,
      jobs:count('jobs'),queued:0,running:0,failed:0,completed:0,results:count('results'),
      feedbackOpen:db.prepare(`SELECT count(*) n FROM feedback f LEFT JOIN feedback_management m ON m.feedback_id=f.id WHERE COALESCE(m.status,'open') ${statusIn(unresolvedFeedback)}`).get(...unresolvedFeedback).n,
      orders:count('orders')};
    for(const row of statusCounts){
      if(waitingJobs.includes(row.status))metrics.queued+=row.n;
      else if(activeJobs.includes(row.status))metrics.running+=row.n;
      else if(row.status==='failed'||row.status==='completed')metrics[row.status]+=row.n;
    }
    // All three series must use the same Beijing day, even across a midnight refresh.
    const daily=receipts.daily.map(({date})=>({date,users:0,jobs:0}));
    const byDate=new Map(daily.map(day=>[day.date,day]));
    const previous={users:0,jobs:0};
    for(const table of ['users','jobs']){
      const counts=db.prepare(`SELECT date(created_at,'+8 hours') AS date,count(*) n FROM ${table}
        WHERE date(created_at,'+8 hours') BETWEEN date(?,?) AND ? GROUP BY date(created_at,'+8 hours')`)
        .all(daily[0].date,`-${days} days`,daily.at(-1).date);
      for(const row of counts){
        if(row.date<daily[0].date)previous[table]+=row.n;
        else byDate.get(row.date)[table]=row.n;
      }
    }
    const available=auth.options();
    return {metrics,revenue:receipts,recentJobs:list('jobs',new URLSearchParams('pageSize=10')).items,daily,previous,
      services:{ai:aiReady(modelConfig()),email:available.emailCode,sms:available.phoneCode,payment:config.payments?.options().enabled||false,storage:config.storage?.provider||'local_server_sqlite'}};
  }

  return async({path,method,query=new URLSearchParams(),readBody,user})=>{
    // Keep an independent authorization boundary even if a future caller skips
    // createAPI's routing guard. Re-read role instead of trusting a request body.
    if(!user?.id)fail(401,'请先登录');
    const actor=db.prepare("SELECT u.id,u.role,COALESCE(m.status,'active') status FROM users u LEFT JOIN user_management m ON m.user_id=u.id WHERE u.id=?").get(user.id);
    if(!actor)fail(401,'请先登录');
    if(actor.role!=='admin'||actor.status!=='active')fail(403,'需要管理员权限');
    if(path==='/api/admin/credit-codes'||path.startsWith('/api/admin/credit-codes/')||path.startsWith('/api/admin/credit-code-items/'))return creditCodes.adminHandle({path,method,query,readBody,user:actor});
    if(path==='/api/admin/revenue'&&method==='GET')return revenue.report(query);
    if(path==='/api/admin/revenue/export'&&method==='GET'){const result=revenue.exportCSV(query);audit(actor,'revenue.export','report',result.filters.startDate+'_'+result.filters.endDate,{startDate:result.filters.startDate,endDate:result.filters.endDate,provider:result.filters.provider,kind:result.filters.kind,rows:result.rows,amountCents:result.amountCents});return result;}
    const manualRefund=path.match(/^\/api\/admin\/orders\/([^/]+)\/manual-refunds$/);
    if(manualRefund){
      parameters(query,[]);const orderId=manualRefund[1];
      const order=db.prepare(`SELECT o.id,o.status,p.provider,p.amount_cents FROM orders o JOIN payment_orders p ON p.order_id=o.id WHERE o.id=?`).get(orderId);
      if(!order)fail(404,'订单不存在或缺少支付记录');
      const read=()=>({orderId:order.id,provider:order.provider,orderStatus:order.status,paidCents:order.amount_cents,records:db.prepare('SELECT id,channel_reference AS channelReference,amount_cents AS amountCents,note,actor_id AS actorId,created_at AS createdAt FROM manual_refund_records WHERE order_id=? ORDER BY created_at,id').all(order.id)});
      if(method==='GET')return read();
      if(method!=='POST')fail(405,'不支持该操作');
      const input=await readBody(),keys=['commandId','channelReference','amountCents','note','confirmed'];
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!keys.includes(key))||!/^[-A-Za-z0-9_]{8,100}$/.test(input.commandId||'')||typeof input.channelReference!=='string'||input.channelReference.trim().length<2||input.channelReference.length>120||/[\u0000-\u001f]/.test(input.channelReference)||!Number.isSafeInteger(input.amountCents)||input.amountCents<=0||typeof input.note!=='string'||input.note.trim().length<2||input.note.length>500||input.confirmed!==true)fail(400,'请确认渠道结果并填写有效退款流水、金额和处理备注');
      transaction(()=>{
        const previous=db.prepare('SELECT order_id,provider,channel_reference,amount_cents,note FROM manual_refund_records WHERE actor_id=? AND command_id=?').get(actor.id,input.commandId);
        if(previous){if(previous.order_id!==order.id||previous.provider!==order.provider||previous.channel_reference!==input.channelReference.trim()||previous.amount_cents!==input.amountCents||previous.note!==input.note.trim())fail(409,'操作标识已用于其他登记');return;}
        if(db.prepare('SELECT status FROM orders WHERE id=?').get(order.id)?.status!=='paid')fail(409,'只有已支付订单可以登记退款流水，请先核对订单状态');
        if(db.prepare('SELECT 1 FROM manual_refund_records WHERE provider=? AND channel_reference=?').get(order.provider,input.channelReference.trim()))fail(409,'该渠道退款流水已登记，请勿重复登记');
        const total=db.prepare('SELECT COALESCE(sum(amount_cents),0) n FROM manual_refund_records WHERE order_id=?').get(order.id).n;
        if(total+input.amountCents>order.amount_cents)fail(409,'登记退款金额超过订单已支付金额，请核对后处理');
        db.prepare('INSERT INTO manual_refund_records(id,order_id,provider,channel_reference,amount_cents,note,actor_id,command_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(),order.id,order.provider,input.channelReference.trim(),input.amountCents,input.note.trim(),actor.id,input.commandId,new Date().toISOString());
        audit(actor,'order.manual_refund_record','order',order.id,{amountCents:input.amountCents,provider:order.provider});
      });
      return {...read(),notice:'仅记录人工核对结果；不发起退款、不核验渠道，也不改变订单状态或权益。'};
    }
    const managedUser=path.match(/^\/api\/admin\/users\/([^/]+)\/(manage|credits|membership|status)$/);
    if(managedUser){parameters(query,[]);if(!config.billing)fail(503,'账户计费管理尚未启用');if(managedUser[2]==='manage'&&method==='GET')return userManagement.detail(managedUser[1]);if(managedUser[2]!=='manage'&&method==='POST')return userManagement.mutate(actor,managedUser[1],managedUser[2],await readBody());fail(404,'用户管理接口不存在');}
    if(path.startsWith('/api/admin/monitoring')){
      parameters(query,path==='/api/admin/monitoring'&&method==='GET'?['range']:[]);
      if(!config.monitoring)fail(503,'运行监控尚未启用');
      if(path==='/api/admin/monitoring'&&method==='GET')return config.monitoring.snapshot({range:query.get('range')??'1h'});
      if(path==='/api/admin/monitoring/settings'&&method==='POST'){
        const input=await readBody();
        return transaction(()=>{const monitoring=config.monitoring.save(input);audit(actor,'monitoring.settings.update','setting','monitoring',{version:monitoring.version,enabled:monitoring.enabled,changedFields:Object.keys(input).filter(key=>key!=='version')});return {settings:monitoring};});
      }
      if(path==='/api/admin/monitoring/sample'&&method==='POST'){
        const input=await readBody();if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)fail(400,'采样不接受外部目标或参数');
        return config.monitoring.manualSample();
      }
      fail(404,'监控接口不存在');
    }
    if(path==='/api/admin/research-images/settings'&&['GET','POST'].includes(method)){parameters(query,[]);return {researchImages:method==='POST'?researchImageSettings.save(actor,await readBody()):researchImageSettings.public()};}
    if(path==='/api/admin/agent-settings'&&['GET','POST'].includes(method)){parameters(query,[]);if(method==='POST')return {agent:agentSettings.save(actor,await readBody())};return {agent:agentSettings.public()};}
    if(path==='/api/admin/agent-settings/test'&&method==='POST'){
      parameters(query,[]);const input=await readBody();if(!input||Object.keys(input).some(name=>name!=='version'))fail(400,'测试仅使用已保存配置');const snapshot=agentSettings.get();if(!snapshot.version||input.version!==snapshot.version)fail(409,'请先保存当前配置后再测试');if(agentTestRunning||Date.now()-agentTestAt<30000)fail(429,'请等待 30 秒后再测试');agentTestRunning=true;agentTestAt=Date.now();
      try{const result=await (config.agentConnectionTest||testAgentConnection)(snapshot);audit(actor,'agent.connection.test','setting','agent',{version:snapshot.version,ok:true,sdkVerified:false});return result;}catch(error){audit(actor,'agent.connection.test','setting','agent',{version:snapshot.version,ok:false,sdkVerified:false});throw error;}finally{agentTestRunning=false;}
    }
    const paymentConfig=()=>({channels:['wechat','alipay'].map(p=>config.payments.settings.summary(p)),catalog:paymentCatalog(db,{all:true}).map(product=>({...product,...productDelivery(product,config.billing,config)})),resourceServices:commerceResourceServices(config.billing,config),encryptionReady:config.payments.settings.encryptionReady,billing:config.billing?.rules(),toolBilling:config.billing?.toolRules?.()});
    if(path==='/api/admin/payments'&&method==='GET'){parameters(query,[]);return paymentConfig();}
    if(path==='/api/admin/billing'&&method==='POST'){parameters(query,[]);const input=await readBody();return transaction(()=>{const billing=config.billing.saveRules(input);audit(actor,'billing.rules.update','setting','billing',{version:billing.version,services:billing.services.map(({key,mode,creditCost})=>({key,mode,creditCost}))});return {billing,toolBilling:config.billing.toolRules(),catalog:paymentConfig().catalog};});}
    if(path==='/api/admin/tool-billing'&&['GET','POST'].includes(method)){parameters(query,[]);if(method==='GET')return {toolBilling:config.billing.toolRules()};const input=await readBody();return transaction(()=>{const toolBilling=config.billing.saveToolRules(input);audit(actor,'billing.tools.update','setting','tool-billing',{version:toolBilling.version,services:toolBilling.services.map(({key,mode,creditCost})=>({key,mode,creditCost}))});return {toolBilling,catalog:paymentConfig().catalog};});}
    const paymentProduct=path.match(/^\/api\/admin\/payments\/products\/([a-zA-Z0-9_-]+)$/);
    if(paymentProduct&&method==='POST'){parameters(query,[]);const input=await readBody();const item=transaction(()=>{const saved=savePaymentProduct(db,paymentProduct[1],input),delivery=productDelivery(saved,config.billing);if(saved.status==='active'&&!delivery.purchasable)fail(409,delivery.unavailableReason);audit(actor,'payment.product.update','product',saved.id,{status:saved.status,priceCents:saved.priceCents,durationDays:saved.durationDays,entitlementType:saved.entitlementType,creditAmount:saved.creditAmount,...(saved.entitlementType==='bundle'?{bundleItems:saved.bundleItems}:saved.entitlementType==='membership'?{membershipItems:saved.membershipItems}:{})});return {...saved,...delivery};});return {item};}
    const paymentChannel=path.match(/^\/api\/admin\/payments\/(wechat|alipay)(\/check)?$/);
    if(paymentChannel&&method==='POST'){
      parameters(query,[]);const provider=paymentChannel[1];
      if(paymentChannel[2]){const summary=config.payments.settings.summary(provider);return {ok:summary.configured,configured:summary.configured,ready:summary.ready,validation:summary.validation};}
      const input=await readBody();return transaction(()=>{const saved=config.payments.settings.save(provider,input,actor.id);audit(actor,'payment.channel.update','payment',provider,{enabled:saved.enabled,configured:saved.configured,changedFields:Object.keys(input).filter(k=>k!=='clearSecrets'),clearedFields:input.clearSecrets||[]});return saved;});
    }
    if(path==='/api/admin/overview'&&method==='GET')return overview(query);
    const listMatch=path.match(/^\/api\/admin\/(users|jobs|results|feedback|orders|usage|audit)$/);
    if(listMatch&&method==='GET')return list(listMatch[1],query);
    if(path==='/api/admin/user-manual'&&method==='POST'){parameters(query,[]);const input=await readBody();if(!input||typeof input!=='object'||Object.keys(input).some(k=>k!=='url'))fail(400,'手册地址无效');return transaction(()=>{saveManualUrl(db,input.url,actor.id);audit(actor,'user_manual.update','setting','user_manual',{url:input.url});return {url:input.url};});}
    if(path==='/api/admin/settings'&&method==='GET'){parameters(query,[]);return settings();}
    if(path==='/api/admin/model'&&['GET','POST'].includes(method)){
      parameters(query,[]);
      if(method==='POST'){
        const input=await readBody();
        if(typeof input.model!=='string'||input.model.length>100||!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(input.model)||typeof input.enabled!=='boolean')fail(400,'模型名称或启停状态无效');
        transaction(()=>{
          const before=publicModelSettings(modelConfig());
          config.settings.save(input.model,input.enabled,actor.id);
          audit(actor,'model.update','setting','ai',{from:{model:before.model,enabled:before.enabled},to:{model:input.model,enabled:input.enabled}});
        });
      }
      const current=settings();
      return {ai:current.ai,storage:current.storage};
    }
    const cancel=path.match(/^\/api\/admin\/jobs\/([^/]+)\/cancel$/);
    if(cancel&&method==='POST'){
      parameters(query,[]);
      transaction(()=>{
        const job=db.prepare('SELECT id,status FROM jobs WHERE id=?').get(cancel[1]);
        if(!job)fail(404,'任务不存在');
        if(!['queued','running'].includes(job.status))fail(409,'任务已结束，不能取消');
        const changed=db.prepare("UPDATE jobs SET status='cancelled',stage='cancelled',updated_at=? WHERE id=? AND status IN ('queued','running')").run(new Date().toISOString(),job.id);
        if(!changed.changes)fail(409,'任务状态已变化，请刷新后重试');
        config.billing?.release(job.id);
        audit(actor,'job.cancel','job',job.id,{from_status:job.status,to_status:'cancelled'});
      });
      worker.cancel(cancel[1]);
      return {ok:true};
    }
    const feedback=path.match(/^\/api\/admin\/feedback\/([^/]+)$/);
    if(feedback&&method==='POST'){
      parameters(query,[]);
      const input=await readBody();
      if(!['open','processing','resolved'].includes(input.status)||typeof input.note!=='string'||input.note.length>2000)fail(400,'请选择有效处理状态，备注最多 2000 字');
      transaction(()=>{
        const record=db.prepare("SELECT f.id,COALESCE(m.status,'open') status,COALESCE(m.note,'') note FROM feedback f LEFT JOIN feedback_management m ON m.feedback_id=f.id WHERE f.id=?").get(feedback[1]);
        if(!record)fail(404,'反馈不存在');
        db.prepare('INSERT INTO feedback_management(feedback_id,status,note,updated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(feedback_id) DO UPDATE SET status=excluded.status,note=excluded.note,updated_by=excluded.updated_by,updated_at=excluded.updated_at')
          .run(record.id,input.status,input.note.trim(),actor.id,new Date().toISOString());
        audit(actor,'feedback.update','feedback',record.id,{from_status:record.status,to_status:input.status,note_changed:record.note!==input.note.trim(),note_length:input.note.trim().length});
      });
      return {ok:true};
    }
    if(path==='/api/admin'&&method==='GET'){
      parameters(query,[]);
      const limited=new URLSearchParams('pageSize=50');
      return {users:list('users',limited).items,jobs:list('jobs',limited).items,feedback:list('feedback',limited).items,orders:list('orders',limited).items};
    }
    fail(404,'管理接口不存在');
  };
}
