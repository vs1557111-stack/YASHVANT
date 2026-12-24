import { createClient } from '@supabase/supabase-js';

const json = (res, status, body) => res.status(status).json(body);
const rupees = n => Math.round(Number(n || 0));
const productOut = p => ({
  id: p.metadata?.slug || p.slug, name: p.name, category: p.category || 'Extrait de Parfum',
  family: p.metadata?.family || '', prices: p.metadata?.prices || { '50ml': Math.round(Number(p.price_paise)/100) },
  stock: p.stock_quantity, image: p.images?.[0] || '', notes: p.metadata?.notes || '',
  desc: p.description || '', top: p.metadata?.top || '', heart: p.metadata?.heart || '', base: p.metadata?.base || '',
  longevity: p.metadata?.longevity || 0, sillage: p.metadata?.sillage || 0
});
const orderOut = o => ({
  id: o.order_number, date: new Date(o.created_at).toISOString().slice(0,10), customerName: o.customer_name,
  email: o.customer_email, phone: o.customer_phone, address: [o.shipping_address?.address, o.shipping_address?.city, o.shipping_address?.pin].filter(Boolean).join(', '),
  state: o.shipping_address?.state || '', payMethod: o.payment_method === 'cod' ? 'Cash on Delivery' : o.payment_method,
  status: ({pending:'Confirmed',confirmed:'Confirmed',processing:'Hand-Poured',packed:'Hand-Poured',shipped:'Dispatched',delivered:'Delivered',cancelled:'Cancelled',refunded:'Refunded'})[o.order_status] || o.order_status,
  items: (o.order_items || []).map(i => ({id:i.sku || i.product_id, name:i.product_name, size:i.selected_variant?.size || '', price:Number(i.unit_price_paise)/100, qty:i.quantity})),
  subtotal:Number(o.subtotal_paise)/100, discount:Number(o.discount_paise)/100, tax:Number(o.tax_paise)/100,
  shipping:Number(o.shipping_paise)/100, total:Number(o.total_paise)/100, vials:o.customer_notes?.split('Vials: ')[1]?.split(', ') || []
});

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(204).end();
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return json(res, 503, {error:'Supabase connection is not configured for this deployment.'});
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const sb = createClient(url, key, { auth:{persistSession:false,autoRefreshToken:false}, global: token ? {headers:{Authorization:`Bearer ${token}`}} : {} });
  const parts = (req.query.path || []).filter(Boolean);
  const path = '/' + parts.join('/');
  const body = req.body || {};
  const userResult = token ? await sb.auth.getUser(token) : {data:{user:null},error:null};
  const user = userResult.data?.user || null;
  const requireUser = () => user ? null : 'Please sign in to continue.';
  const staffCheck = async () => {
    if (!user) return false;
    const {data,error} = await sb.rpc('feol_is_staff');
    return !error && data === true;
  };
  try {
    if (path === '/auth/register' && req.method === 'POST') {
      const {data,error} = await sb.auth.signUp({email:String(body.email||'').trim().toLowerCase(),password:String(body.password||''),options:{data:{full_name:body.name||''}}});
      if (error) return json(res,400,{error:error.message});
      if (!data.session) return json(res,200,{needsConfirmation:true,message:'Check your email to confirm your FEOL account, then sign in.'});
      return json(res,201,{token:data.session.access_token,user:{email:data.user.email,name:body.name||data.user.email.split('@')[0],role:'customer'}});
    }
    if (path === '/auth/login' && req.method === 'POST') {
      const {data,error} = await sb.auth.signInWithPassword({email:String(body.email||'').trim().toLowerCase(),password:String(body.password||'')});
      if (error) return json(res,401,{error:'Email or password is incorrect.'});
      const authSb = createClient(url, key, {auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${data.session.access_token}`}}});
      const {data:profile} = await authSb.from('profiles').select('full_name').eq('id',data.user.id).maybeSingle();
      const {data:staffFlag} = await authSb.rpc('feol_is_staff');
      const isStaff = staffFlag === true;
      return json(res,200,{token:data.session.access_token,user:{email:data.user.email,name:profile?.full_name||data.user.user_metadata?.full_name||data.user.email.split('@')[0],role:isStaff?'admin':'customer'}});
    }
    if (path === '/auth/me' && req.method === 'GET') {
      if (!user) return json(res,401,{error:'Unauthenticated'});
      const {data:profile} = await sb.from('profiles').select('full_name').eq('id',user.id).maybeSingle();
      const isStaff = await staffCheck();
      return json(res,200,{user:{id:user.id,email:user.email,name:profile?.full_name||user.user_metadata?.full_name||user.email.split('@')[0],role:isStaff?'admin':'customer'}});
    }
    if (path === '/products' && req.method === 'GET') {
      const {data,error} = await sb.from('products').select('*').eq('is_active',true).order('sort_order');
      if (error) throw error;
      return json(res,200,(data||[]).map(productOut));
    }
    if (path === '/coupons/validate' && req.method === 'POST') {
      const {data,error} = await sb.from('coupons').select('*').eq('code',String(body.code||'').toUpperCase()).eq('is_active',true).maybeSingle();
      if (error || !data) return json(res,404,{valid:false,msg:'Privilege code is not valid.'});
      const subtotal = rupees(body.subtotal);
      if (subtotal < Number(data.min_order_paise)/100) return json(res,400,{valid:false,msg:'Minimum order requirement not met.'});
      const discount = data.discount_type === 'percent' ? Math.round(subtotal*Number(data.discount_value)/100) : Number(data.discount_value);
      return json(res,200,{valid:true,coupon:{code:data.code,type:data.discount_type==='fixed'?'flat':data.discount_type,value:Number(data.discount_value),active:true},discount,msg:`${data.code} applied.`});
    }
    if (path === '/orders' && req.method === 'POST') {
      const unauth = requireUser(); if (unauth) return json(res,401,{error:unauth});
      if (!String(body.payMethod||'').toLowerCase().includes('delivery') && !String(body.payMethod||'').toLowerCase().includes('cash') && !String(body.payMethod||'').toLowerCase().includes('cod')) return json(res,503,{error:'Online payments are not activated yet. Choose Cash on Delivery for now.'});
      const payload = {...body, userId:user.id};
      const {data,error} = await sb.rpc('feol_create_cod_order',{p_payload:payload});
      if (error) return json(res,400,{error:error.message});
      return json(res,201,{...data,id:data.order_number,date:new Date(data.created_at).toISOString().slice(0,10),status:'Confirmed',customerName:data.customer_name,email:data.customer_email,phone:data.customer_phone,address:[body.address,body.city,body.pin].filter(Boolean).join(', '),state:body.state,payMethod:'Cash on Delivery',items:body.items,subtotal:Number(data.subtotal_paise)/100,discount:Number(data.discount_paise)/100,tax:Number(data.tax_paise)/100,shipping:Number(data.shipping_paise)/100,total:Number(data.total_paise)/100,vials:body.vials||[]});
    }
    if (path === '/orders' && req.method === 'GET') {
      const unauth = requireUser(); if (unauth) return json(res,401,{error:unauth});
      const isStaff = await staffCheck();
      let query = sb.from('orders').select('*,order_items(*)').order('created_at',{ascending:false});
      if (!isStaff) query = query.eq('user_id',user.id);
      const {data,error} = await query; if (error) throw error;
      return json(res,200,(data||[]).map(orderOut));
    }
    if (path.startsWith('/orders/') && path.endsWith('/status') && req.method === 'PATCH') {
      if (!(await staffCheck())) return json(res,403,{error:'Admin access required.'});
      const id = path.split('/')[2];
      const statusMap = {'Confirmed':'confirmed','Hand-Poured':'processing','Dispatched':'shipped','Delivered':'delivered','Cancelled':'cancelled'};
      const {data,error} = await sb.from('orders').update({order_status:statusMap[body.status]||body.status}).eq('order_number',id).select().single();
      if (error) throw error; return json(res,200,{id,status:body.status});
    }
    if (path === '/admin/metrics' && req.method === 'GET') {
      if (!(await staffCheck())) return json(res,403,{error:'Admin access required.'});
      const [orders,products,customers] = await Promise.all([sb.from('orders').select('total_paise'),sb.from('products').select('stock_quantity'),sb.from('profiles').select('id',{count:'exact',head:true})]);
      return json(res,200,{revenue:(orders.data||[]).reduce((n,o)=>n+Number(o.total_paise)/100,0),ordersCount:(orders.data||[]).length,lowStock:(products.data||[]).filter(p=>p.stock_quantity<=4).length,customers:customers.count||0});
    }
    if (path === '/admin/export' && req.method === 'GET') {
      if (!(await staffCheck())) return json(res,403,{error:'Admin access required.'});
      const [products,orders,coupons] = await Promise.all([sb.from('products').select('*'),sb.from('orders').select('*,order_items(*)'),sb.from('coupons').select('*')]);
      return json(res,200,{exportedAt:new Date().toISOString(),products:products.data||[],orders:orders.data||[],coupons:coupons.data||[]});
    }
    if (path === '/coupons' && req.method === 'GET') {
      if (!(await staffCheck())) return json(res,403,{error:'Admin access required.'});
      const {data,error} = await sb.from('coupons').select('*').order('created_at',{ascending:false}); if(error)throw error;
      return json(res,200,(data||[]).map(c=>({code:c.code,type:c.discount_type==='fixed'?'flat':c.discount_type,value:Number(c.discount_value),minOrder:Number(c.min_order_paise)/100,active:c.is_active})));
    }
    if (path === '/coupons' && req.method === 'POST') {
      if (!(await staffCheck())) return json(res,403,{error:'Admin access required.'});
      const {data,error} = await sb.from('coupons').insert({code:String(body.code).toUpperCase(),discount_type:body.type==='flat'?'fixed':body.type,discount_value:body.value,min_order_paise:Math.round(Number(body.minOrder||0)*100),is_active:true}).select().single(); if(error)throw error;
      return json(res,201,{code:data.code,type:data.discount_type==='fixed'?'flat':data.discount_type,value:Number(data.discount_value),active:data.is_active});
    }
    if (path.startsWith('/products/') && req.method === 'PATCH') {
      if (!(await staffCheck())) return json(res,403,{error:'Admin access required.'});
      const slug=path.split('/')[2]; const {data:existing,error:readErr}=await sb.from('products').select('*').eq('slug',slug).single(); if(readErr)throw readErr;
      const meta={...(existing.metadata||{})}; if(body.prices)meta.prices=body.prices;
      const update={metadata:meta}; if(body.stock!==undefined)update.stock_quantity=Number(body.stock);
      const {data,error}=await sb.from('products').update(update).eq('slug',slug).select().single(); if(error)throw error;
      return json(res,200,productOut(data));
    }
    if (path === '/products' && req.method === 'POST') {
      if (!(await staffCheck())) return json(res,403,{error:'Admin access required.'});
      const price=Number(body.prices?.['50ml']||6500); const slug=String(body.id||`feol-${Date.now()}`).toLowerCase();
      const {data,error}=await sb.from('products').insert({slug,name:body.name,category:body.category,description:body.desc,price_paise:price*100,stock_quantity:Number(body.stock||0),images:[body.image],is_active:true,metadata:{slug,prices:body.prices,family:body.family,notes:body.notes,top:body.top,heart:body.heart,base:body.base,longevity:body.longevity,sillage:body.sillage}}).select().single(); if(error)throw error;
      return json(res,201,productOut(data));
    }
    return json(res,404,{error:'Endpoint not found.'});
  } catch (e) { console.error('FEOL API:',e); return json(res,500,{error:'Request could not be completed. Please try again.'}); }
}
