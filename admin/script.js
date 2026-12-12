const STORE_API='https://fpvgate-store.fpvgate-analytics.workers.dev';
const ANALYTICS_API='https://fpvgate-analytics.fpvgate-analytics.workers.dev';
const PORTAL_PARAMS=new URLSearchParams(window.location.search);
const DEBUG_ORDER_COUNT=Math.max(0,Number.parseInt(PORTAL_PARAMS.get('debug')||'0',10)||0);
const IS_DEBUG_PORTAL=DEBUG_ORDER_COUNT>0;
let adminToken='',currentFilter=null,ordersData=[],liveStatsInterval=null,currentEditImages=[],selectedOrderIds=new Set(),reviewOrderProducts=[],reviewOrderSelections=[{productId:'',quantity:1}];

function cloneData(value){return JSON.parse(JSON.stringify(value))}
function toNumber(value){const n=Number.parseFloat(value);return Number.isFinite(n)?n:0}
function parseStockQuantity(value){const n=Number.parseInt(value,10);return Number.isFinite(n)?n:0}
function formatDateKey(date){const d=new Date(date);const year=d.getFullYear();const month=String(d.getMonth()+1).padStart(2,'0');const day=String(d.getDate()).padStart(2,'0');return`${year}-${month}-${day}`}
function debugTimestamp(daysAgo,hour,minute){const d=new Date();d.setHours(hour,minute,0,0);d.setDate(d.getDate()-daysAgo);return d.toISOString()}
function shiftTimestamp(iso,hours){const d=new Date(iso);d.setTime(d.getTime()+hours*60*60*1000);return d.toISOString()}
const DEBUG_CUSTOMERS=[{name:'Amelia Carter',email:'amelia.carter@example.test'},{name:'Marcus Nguyen',email:'marcus.nguyen@example.test'},{name:'Sophie Walker',email:'sophie.walker@example.test'},{name:'Logan Brooks',email:'logan.brooks@example.test'},{name:'Hannah Patel',email:'hannah.patel@example.test'},{name:'Ethan Ross',email:'ethan.ross@example.test'},{name:'Olivia Reed',email:'olivia.reed@example.test'},{name:'Noah Bennett',email:'noah.bennett@example.test'}];
const DEBUG_DESTINATIONS=[{country:'GB',city:'Bedford',postalCode:'MK40 1AA',address1:'14 High Street',shippingMethod:'Royal Mail Tracked 24',shippingFee:4.99},{country:'GB',city:'Leeds',postalCode:'LS1 4DY',address1:'22 Wellington Place',shippingMethod:'Royal Mail Tracked 24',shippingFee:4.99},{country:'GB',city:'Bristol',postalCode:'BS1 5AH',address1:'9 Queen Square',shippingMethod:'DPD Next Day',shippingFee:6.49},{country:'IE',city:'Dublin',postalCode:'D02 X285',address1:'18 Pembroke Lane',shippingMethod:'International Tracked',shippingFee:8.99},{country:'DE',city:'Berlin',postalCode:'10115',address1:'7 Friedrichstrasse',shippingMethod:'International Tracked',shippingFee:9.49}];
function buildDebugCatalog(products){const realProducts=(products||[]).filter(Boolean);const activeProducts=realProducts.filter((product)=>product.active!==false);if(activeProducts.length>0)return activeProducts;if(realProducts.length>0)return realProducts;return[{product_id:'fpvgate-debug-unit',product_name:'FPVGate Debug Unit',sku:'FPVG-DEBUG',price:49.99,stock_quantity:DEBUG_ORDER_COUNT+10,low_stock_threshold:5,unit_cost:18,active:true,images:'[]'}]}
function sortOrdersByDateDesc(orders){return cloneData(orders||[]).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))}
function buildDebugOverlay(products,debugOrderCount=DEBUG_ORDER_COUNT){const catalog=buildDebugCatalog(products);const soldByProduct={};const orders=[];const trackingByOrder={};for(let i=0;i<debugOrderCount;i++){const product=cloneData(catalog[i%catalog.length]);const customer=DEBUG_CUSTOMERS[i%DEBUG_CUSTOMERS.length];const destination=DEBUG_DESTINATIONS[i%DEBUG_DESTINATIONS.length];const createdAt=debugTimestamp(i,8+(i%6),11+(i*7)%40);const itemPrice=Number(toNumber(product.price).toFixed(2));const unitCost=Number(toNumber(product.unit_cost).toFixed(2));const shippingFee=Number(toNumber(destination.shippingFee).toFixed(2));const orderId=980000+debugOrderCount-i;const trackingNumber=`DBG${String(7000000000+i).slice(-10)}`;soldByProduct[product.product_id]=(soldByProduct[product.product_id]||0)+1;orders.push({id:orderId,invoice_number:`FPVG-${3000+debugOrderCount-i}`,created_at:createdAt,customer_name:customer.name,customer_email:customer.email,status:'completed',labels:[],tracking_number:trackingNumber,total:Number((itemPrice+shippingFee).toFixed(2)),shipping_fees:shippingFee,shipping_method:destination.shippingMethod,archived:false,label_url:`about:blank#debug-label-${orderId}`,shipping_address:{name:customer.name,address1:destination.address1,city:destination.city,postalCode:destination.postalCode,country:destination.country},items:[{id:product.product_id,name:product.product_name,sku:product.sku||product.product_id,quantity:1,price:itemPrice,totalPrice:itemPrice,unit_cost:unitCost}]});trackingByOrder[orderId]=[{status:'PRE_TRANSIT',status_details:'Shipping label created',status_date:shiftTimestamp(createdAt,1),location_city:'Bedford',location_country:'GB'},{status:'TRANSIT',status_details:'Parcel processed in network',status_date:shiftTimestamp(createdAt,3),location_city:destination.city,location_country:destination.country},{status:'DELIVERED',status_details:'Delivered to customer',status_date:shiftTimestamp(createdAt,6),location_city:destination.city,location_country:destination.country}]}const inventory=(products||[]).map((product)=>{const sold=soldByProduct[product.product_id]||0;return{...cloneData(product),stock_quantity:Math.max(0,parseStockQuantity(product.stock_quantity)-sold)}});return{orders,soldByProduct,trackingByOrder,inventory}}
function mergeOrderCounts(liveCounts){const merged=new Map();(liveCounts||[]).forEach((entry)=>{const status=entry&&entry.status;if(!status)return;merged.set(status,toNumber(entry.count))});merged.set('completed',DEBUG_ORDER_COUNT);return[...merged.entries()].map(([status,count])=>({status,count}))}
function getDebugDateWindow(overlay,days){const today=new Date();today.setHours(0,0,0,0);if(days==='all'){const oldest=overlay.orders.length?new Date(overlay.orders[overlay.orders.length-1].created_at):new Date(today);oldest.setHours(0,0,0,0);return{start:oldest,end:today}}const span=Math.max(1,Number.parseInt(days,10)||30);const start=new Date(today);start.setDate(today.getDate()-(span-1));return{start,end:today}}
function getDebugAnalyticsDataset(overlay,days){const {start,end}=getDebugDateWindow(overlay,days);const filteredOrders=overlay.orders.filter((order)=>{const created=new Date(order.created_at);created.setHours(0,0,0,0);return created>=start&&created<=end});const dayMap=new Map();const cursor=new Date(start);while(cursor<=end){const dateKey=formatDateKey(cursor);dayMap.set(dateKey,{date:dateKey,revenue:0,manufacture_cost:0,shipping_cost:0,profit:0,orders:0});cursor.setDate(cursor.getDate()+1)}const productMap=new Map();const countryMap=new Map();filteredOrders.forEach((order)=>{const dateKey=formatDateKey(order.created_at);const row=dayMap.get(dateKey);if(!row)return;const manufactureCost=order.items.reduce((sum,item)=>sum+toNumber(item.unit_cost)*toNumber(item.quantity||1),0);const shippingCost=toNumber(order.shipping_fees);row.revenue=Number((row.revenue+toNumber(order.total)).toFixed(2));row.manufacture_cost=Number((row.manufacture_cost+manufactureCost).toFixed(2));row.shipping_cost=Number((row.shipping_cost+shippingCost).toFixed(2));row.profit=Number((row.profit+toNumber(order.total)-manufactureCost-shippingCost).toFixed(2));row.orders+=1;order.items.forEach((item)=>{const current=productMap.get(item.id)||{name:item.name,units_sold:0,revenue:0,total_cost:0,profit:0,margin:0};current.units_sold+=toNumber(item.quantity||1);current.revenue=Number((current.revenue+toNumber(item.totalPrice)).toFixed(2));current.total_cost=Number((current.total_cost+toNumber(item.unit_cost)*toNumber(item.quantity||1)).toFixed(2));current.profit=Number((current.revenue-current.total_cost).toFixed(2));current.margin=current.revenue>0?Number(((current.profit/current.revenue)*100).toFixed(2)):0;productMap.set(item.id,current)});const countryCode=(order.shipping_address&&order.shipping_address.country)||'GB';const countryRow=countryMap.get(countryCode)||{country:countryCode,orders:0,revenue:0};countryRow.orders+=1;countryRow.revenue=Number((countryRow.revenue+toNumber(order.total)).toFixed(2));countryMap.set(countryCode,countryRow)});const timeSeries=[...dayMap.values()];const summary=timeSeries.reduce((acc,row)=>{acc.total_revenue+=row.revenue;acc.manufacture_cost+=row.manufacture_cost;acc.shipping_cost+=row.shipping_cost;acc.gross_profit+=row.profit;acc.total_orders+=row.orders;return acc},{total_revenue:0,net_revenue:0,total_refunds:0,manufacture_cost:0,shipping_cost:0,gross_profit:0,gross_margin:0,avg_order_value:0,total_orders:0});summary.total_revenue=Number(summary.total_revenue.toFixed(2));summary.net_revenue=summary.total_revenue;summary.total_refunds=0;summary.manufacture_cost=Number(summary.manufacture_cost.toFixed(2));summary.shipping_cost=Number(summary.shipping_cost.toFixed(2));summary.gross_profit=Number(summary.gross_profit.toFixed(2));summary.gross_margin=summary.net_revenue>0?Number(((summary.gross_profit/summary.net_revenue)*100).toFixed(1)):0;summary.avg_order_value=summary.total_orders>0?Number((summary.total_revenue/summary.total_orders).toFixed(2)):0;return{summary,time_series:timeSeries,products:[...productMap.values()].sort((a,b)=>b.units_sold-a.units_sold||b.revenue-a.revenue),countries:[...countryMap.values()].sort((a,b)=>b.orders-a.orders||b.revenue-a.revenue)}}
function getDebugOrderCounts(){return[{status:'completed',count:DEBUG_ORDER_COUNT}]}
async function rawStoreApi(path,method='GET',body=null){const o={method,headers:{'Authorization':`Bearer ${adminToken}`,'Content-Type':'application/json'}};if(body)o.body=JSON.stringify(body);const r=await fetch(`${STORE_API}${path}`,o);return r.json()}
async function rawAnalyticsApi(path){const r=await fetch(`${ANALYTICS_API}${path}`,{headers:{'Authorization':`Bearer ${adminToken}`}});return r.json()}
async function getDebugStoreResponse(path,method){if((method||'GET').toUpperCase()!=='GET')return{error:'Debug mode is read-only'};const url=new URL(path,'https://debug.fpvgate.local');const pathname=url.pathname;const parts=pathname.split('/').filter(Boolean);const inventoryResponse=await rawStoreApi('/api/inventory');const liveCompletedResponse=await rawStoreApi('/api/orders?status=completed');const liveCompletedOrders=sortOrdersByDateDesc(Array.isArray(liveCompletedResponse.orders)?liveCompletedResponse.orders:[]);const visibleRealCompletedOrders=liveCompletedOrders.slice(0,DEBUG_ORDER_COUNT);const fakeOrderCount=Math.max(0,DEBUG_ORDER_COUNT-visibleRealCompletedOrders.length);const overlay=buildDebugOverlay(inventoryResponse.products||[],fakeOrderCount);if(pathname==='/api/orders'){const liveOrdersResponse=await rawStoreApi(path);const liveOrders=Array.isArray(liveOrdersResponse.orders)?cloneData(liveOrdersResponse.orders):[];if(url.searchParams.get('archived')==='1')return{orders:liveOrders,counts:mergeOrderCounts(liveOrdersResponse.counts)};if(url.searchParams.get('status')==='completed'){const mergedCompletedOrders=sortOrdersByDateDesc([...visibleRealCompletedOrders,...overlay.orders]);return{orders:mergedCompletedOrders,counts:mergeOrderCounts(liveOrdersResponse.counts)}}if(url.searchParams.get('status'))return{orders:liveOrders,counts:mergeOrderCounts(liveOrdersResponse.counts)};const visibleCompletedIds=new Set(visibleRealCompletedOrders.map((order)=>order.id));const filteredLiveOrders=liveOrders.filter((order)=>order.status!=='completed'||visibleCompletedIds.has(order.id));const mergedOrders=sortOrdersByDateDesc([...filteredLiveOrders,...overlay.orders]);return{orders:mergedOrders,counts:mergeOrderCounts(liveOrdersResponse.counts)}}if(parts[0]==='api'&&parts[1]==='orders'&&parts[2]){const orderId=Number.parseInt(parts[2],10);const order=overlay.orders.find((item)=>item.id===orderId);if(!order)return rawStoreApi(path,method);if(parts.length===3)return cloneData(order);if(parts[3]==='comments')return{comments:[]};if(parts[3]==='refunds')return{refunds:[]};if(parts[3]==='tracking')return{events:cloneData(overlay.trackingByOrder[orderId]||[])};if(parts[3]==='return')return{return:null};return rawStoreApi(path,method)}if(pathname==='/api/inventory')return{products:cloneData(overlay.inventory)};if(parts[0]==='api'&&parts[1]==='inventory'&&parts[2]){const productId=decodeURIComponent(parts[2]);const product=overlay.inventory.find((item)=>item.product_id===productId);if(!product)return{error:'Product not found'};if(parts.length===3)return cloneData(product);if(parts[3]==='log'){const liveLog=await rawStoreApi(`/api/inventory/${encodeURIComponent(productId)}/log`);const log=Array.isArray(liveLog.log)?cloneData(liveLog.log):[];const sold=overlay.soldByProduct[productId]||0;if(sold>0)log.unshift({change_amount:-sold,reason:`Debug completed orders (?debug=${DEBUG_ORDER_COUNT})`,created_at:new Date().toISOString()});return{log}}}if(pathname==='/api/analytics')return getDebugAnalyticsDataset(overlay,url.searchParams.get('days')||30);return rawStoreApi(path,method)}
function exampleReadOnly(){if(!IS_DEBUG_PORTAL)return false;alert('Debug mode is read-only. Use the normal admin URL to make live changes.');return true}

async function initAuth(){
  const params=new URLSearchParams(window.location.search);
  const urlToken=params.get('token');
  if(urlToken){
    const remember=params.get('remember')==='1' || localStorage.getItem('fpvgate_remember')==='1';
    if(remember){localStorage.setItem('fpvgate_admin_token',urlToken)}else{sessionStorage.setItem('fpvgate_admin_token',urlToken)}
    params.delete('token');params.delete('remember');
    const query=params.toString();
    window.history.replaceState({},'',query?`${window.location.pathname}?${query}`:window.location.pathname)
  }
  const rememberMe=localStorage.getItem('fpvgate_remember')==='1';
  const token=rememberMe?localStorage.getItem('fpvgate_admin_token'):sessionStorage.getItem('fpvgate_admin_token');
  if(!token){showAuthOverlay();return}
  if(rememberMe)document.getElementById('remember-me').checked=true;
  try{
    const r=await fetch(STORE_API+'/auth/verify',{headers:{'Authorization':'Bearer '+token}});
    if(!r.ok){localStorage.removeItem('fpvgate_admin_token');sessionStorage.removeItem('fpvgate_admin_token');showAuthOverlay();return}
    const user=await r.json();
    adminToken=token;
    document.getElementById('auth-overlay').style.display='none';
    document.getElementById('main-content').style.display='flex';
    if(user.email){document.getElementById('user-email').textContent=user.email}
    if(user.picture){const av=document.getElementById('user-avatar');av.src=user.picture;av.style.display='block'}
    document.getElementById('sign-out-btn').style.display='block';
    if (typeof openSupportLanding !== 'function' || !openSupportLanding()) loadDashboard();
  }catch(e){localStorage.removeItem('fpvgate_admin_token');sessionStorage.removeItem('fpvgate_admin_token');showAuthOverlay()}
}
function showAuthOverlay(){document.getElementById('auth-overlay').style.display='flex';document.getElementById('main-content').style.display='none'}
function signOut(){localStorage.removeItem('fpvgate_admin_token');localStorage.removeItem('fpvgate_remember');sessionStorage.removeItem('fpvgate_admin_token');adminToken='';showAuthOverlay()}
window.addEventListener('DOMContentLoaded',()=>{initAuth()});

let currentEmailFilter=null;
function switchSection(name,btn){document.querySelectorAll('.section').forEach(s=>s.classList.remove('active'));document.querySelectorAll('.nav-item').forEach(n=>n.classList.remove('active'));document.getElementById('section-'+name).classList.add('active');if(btn)btn.classList.add('active');document.getElementById('sidebar').classList.remove('open');document.getElementById('sidebar-overlay').classList.remove('open');document.body.classList.remove('no-scroll');if(liveStatsInterval){clearInterval(liveStatsInterval);liveStatsInterval=null}if(name==='dashboard')loadDashboard();else if(name==='orders')loadOrders();else if(name==='shipping')loadShipping();else if(name==='livestats'){loadLiveStats();liveStatsInterval=setInterval(loadLiveStats,30000)}else if(name==='inventory')loadInventory();else if(name==='discounts')loadDiscounts();else if(name==='flasherstats')loadFlasherStats();else if(name==='c5stats')loadC5Stats();else if(name==='firmwareapi')loadFirmwareApiSection();else if(name==='analytics')loadAnalytics();else if(name==='users')loadUsers();else if(name==='tickets')loadSupportTickets();else if(name==='emails')loadEmails();else if(name==='tools')loadShortUrls()}
function toggleSidebar(){const sb=document.getElementById('sidebar');const ov=document.getElementById('sidebar-overlay');sb.classList.toggle('open');ov.classList.toggle('open');document.body.classList.toggle('no-scroll',sb.classList.contains('open'))}

async function storeApi(path,method='GET',body=null){if(IS_DEBUG_PORTAL)return getDebugStoreResponse(path,method,body);return rawStoreApi(path,method,body)}
async function analyticsApi(path){return rawAnalyticsApi(path)}

async function loadDashboardFlasher(id, endpoint) {
    const card = document.getElementById(id);
    const flashes = card.querySelector('[data-flashes]');
    const rate = card.querySelector('[data-rate]');
    const status = card.querySelector('[data-status]');
    try {
        const data = await analyticsApi(endpoint);
        const result = data.success_rate ?? (Number.isFinite(data.total_events) && {successes: 0});
        if (!Number.isFinite(result?.successes)) throw new Error('Missing flash counts');
        flashes.textContent = result.successes.toLocaleString();
        rate.textContent = result.rate ?? '\u2014';
        status.hidden = true;
    } catch {
        flashes.textContent = '\u2014';
        rate.textContent = '\u2014';
        status.textContent = 'Stats unavailable';
        status.hidden = false;
    }
}

async function loadDashboardInbox(category) {
    const card = document.getElementById('dash-inbox-' + category);
    const status = card.querySelector('[data-status]');
    const values = card.querySelectorAll('[data-ticket-status]');
    try {
        const data = await supportApi('/api/tickets?type=' + category);
        if (!Array.isArray(data.counts)) throw new Error('Missing inbox counts');
        for (const value of values) {
            const count = data.counts.find(row => row.status === value.dataset.ticketStatus)?.count ?? 0;
            value.textContent = count.toLocaleString();
        }
        status.hidden = true;
    } catch {
        for (const value of values) value.textContent = '\u2014';
        status.textContent = 'Inbox stats unavailable';
        status.hidden = false;
    }
}

async function loadDashboard(){
    void loadDashboardInbox('support');
    void loadDashboardInbox('distributor');
    void loadDashboardFlasher('dash-timer-flasher', '/stats/detailed?days=30');
    void loadDashboardFlasher('dash-c5-flasher', '/stats/c5?days=30');
    if (typeof refreshFirmwareApiBadge === 'function') void refreshFirmwareApiBadge();
    try{const d=await storeApi('/api/orders');const c={};(d.counts||[]).forEach(x=>c[x.status]=x.count);document.getElementById('dash-new').textContent=c['new']||0;document.getElementById('dash-label').textContent=c['label_created']||0;document.getElementById('dash-shipped').textContent=c['shipped']||0;document.getElementById('dash-completed').textContent=c['completed']||0}catch(e){}try{const l=await analyticsApi('/stats/live');document.getElementById('dash-viewers').textContent=l.total_active_viewers||0;document.getElementById('dash-store-visitors').textContent=l.active_store_visitors||0;document.getElementById('dash-cart-users').textContent=l.active_cart_users||0;document.getElementById('dash-conversion').textContent=(l.conversion_rate_30d||'0.00')+'%'}catch(e){}try{const inv=await storeApi('/api/inventory');const low=(inv.products||[]).filter(p=>p.stock_quantity<=p.low_stock_threshold).length;const b=document.getElementById('low-stock-badge');if(low>0){b.textContent=low;b.style.display='inline'}else b.style.display='none'}catch(e){}}

async function loadOrders(){const ld=document.getElementById('orders-loading'),tb=document.getElementById('orders-table'),em=document.getElementById('orders-empty');ld.style.display='block';tb.style.display='none';em.style.display='none';try{let p='';if(currentFilter==='archived')p='?archived=1';else if(currentFilter)p=`?status=${currentFilter}`;const d=await storeApi(`/api/orders${p}`);ordersData=d.orders||[];const m={};(d.counts||[]).forEach(c=>m[c.status]=c.count);document.getElementById('count-new').textContent=m['new']||0;document.getElementById('count-label').textContent=m['label_created']||0;document.getElementById('count-shipped').textContent=m['shipped']||0;document.getElementById('count-completed').textContent=m['completed']||0;renderOrders(ordersData);ld.style.display='none';if(ordersData.length===0)em.style.display='block';else tb.style.display='table'}catch(e){ld.innerHTML=`<div class="error-text">Failed to load orders: ${e.message}</div>`}}
const LABEL_COLORS={'urgent':'#e53e3e','priority':'#ed8936','vip':'#9f7aea','gift':'#d53f8c','wholesale':'#38b2ac','preorder':'#4299e1','international':'#667eea','issue':'#f56565','custom':'#718096','review':'#ecc94b'};
function labelColor(l){return LABEL_COLORS[l.toLowerCase()]||'#718096'}
function renderLabelPills(labels){if(!labels||!labels.length)return'';return labels.map(l=>`<span class="order-label" style="background:${labelColor(l)}">${escHtml(l)}</span>`).join('')}
function renderOrders(orders){selectedOrderIds.clear();updateBulkBar();const tb=document.getElementById('orders-body');tb.innerHTML='';const sa=document.getElementById('select-all');if(sa)sa.checked=false;orders.forEach(o=>{const tr=document.createElement('tr');tr.className='clickable';const ic=Array.isArray(o.items)?o.items.reduce((s,i)=>s+(i.quantity||1),0):'-';const dt=new Date(o.created_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});tr.innerHTML=`<td onclick="event.stopPropagation()"><input type="checkbox" class="order-cb" data-id="${o.id}" onchange="toggleOrderSelect(${o.id},this.checked)"></td><td><strong>#${o.invoice_number||o.id}</strong></td><td>${dt}</td><td>${escHtml(o.customer_name)}</td><td>${ic}</td><td>&pound;${parseFloat(o.total).toFixed(2)}</td><td>${renderLabelPills(o.labels)}</td><td><span class="status-badge status-${o.status}">${formatStatus(o.status)}</span></td><td>${o.tracking_number?escHtml(o.tracking_number):'-'}</td>`;tr.onclick=()=>openDetail(o.id);tb.appendChild(tr)})}
function toggleOrderSelect(id,checked){if(checked)selectedOrderIds.add(id);else selectedOrderIds.delete(id);updateBulkBar()}
function toggleSelectAll(checked){document.querySelectorAll('.order-cb').forEach(cb=>{cb.checked=checked;const id=parseInt(cb.dataset.id);if(checked)selectedOrderIds.add(id);else selectedOrderIds.delete(id)});updateBulkBar()}
function updateBulkBar(){const bar=document.getElementById('bulk-bar');const cnt=document.getElementById('bulk-count');if(!bar)return;if(selectedOrderIds.size>0){bar.style.display='flex';cnt.textContent=selectedOrderIds.size+' selected'}else{bar.style.display='none'}}
function clearSelection(){selectedOrderIds.clear();document.querySelectorAll('.order-cb').forEach(cb=>cb.checked=false);const sa=document.getElementById('select-all');if(sa)sa.checked=false;updateBulkBar()}
async function bulkAddLabel(){if(exampleReadOnly())return;const l=prompt('Enter label to add to '+selectedOrderIds.size+' orders:');if(!l)return;const label=l.trim().toLowerCase();for(const id of selectedOrderIds){const order=ordersData.find(o=>o.id===id);const existing=order?.labels||[];if(!existing.includes(label)){await storeApi(`/api/orders/${id}/labels`,'PUT',{labels:[...existing,label]})}}clearSelection();loadOrders()}
async function bulkArchive(archive){if(exampleReadOnly())return;const action=archive?'archive':'unarchive';if(!confirm(`${action.charAt(0).toUpperCase()+action.slice(1)} ${selectedOrderIds.size} orders?`))return;for(const id of selectedOrderIds){await storeApi(`/api/orders/${id}/archive`,'POST',{archived:archive})}clearSelection();loadOrders()}
function filterOrders(s,btn){currentFilter=s;document.querySelectorAll('.filter-btn').forEach(b=>b.classList.remove('active'));btn.classList.add('active');loadOrders()}
let currentDetailOrderLabels=[];
let currentDetailOrderId=null;
let distributorOrderRequestId = null;
async function addLabel(id){if(exampleReadOnly())return;const l=prompt('Enter label name (e.g. urgent, priority, vip, gift, wholesale, preorder, international, issue):');if(!l)return;const labels=[...currentDetailOrderLabels,l.trim().toLowerCase()];const unique=[...new Set(labels)];try{await storeApi(`/api/orders/${id}/labels`,'PUT',{labels:unique});openDetail(id);loadOrders()}catch(e){alert('Failed: '+e.message)}}
async function removeLabel(id,label){if(exampleReadOnly())return;const labels=currentDetailOrderLabels.filter(l=>l!==label);try{await storeApi(`/api/orders/${id}/labels`,'PUT',{labels});openDetail(id);loadOrders()}catch(e){alert('Failed: '+e.message)}}
async function archiveOrder(id,archive){if(exampleReadOnly())return;if(archive&&!confirm('Archive this order? It will be hidden from the main list.'))return;try{await storeApi(`/api/orders/${id}/archive`,'POST',{archived:archive});closeDetail();loadOrders()}catch(e){alert('Failed: '+e.message)}}
async function openDetail(id){const p=document.getElementById('detail-panel'),ov=document.getElementById('detail-overlay'),c=document.getElementById('detail-content');p.style.removeProperty('background-color');p.classList.add('open');ov.classList.add('open');document.body.classList.add('no-scroll');c.innerHTML='<div class="loading"><div class="spinner"></div>Loading...</div>';try{const o=await storeApi(`/api/orders/${id}?shippingHistory=1`);if(o.error)throw new Error(o.error);const cm=await storeApi(`/api/orders/${id}/comments`);const rf=await storeApi(`/api/orders/${id}/refunds`);const tk=await storeApi(`/api/orders/${id}/tracking`);const rt=await storeApi(`/api/orders/${id}/return`);document.getElementById('detail-title').textContent=`Order #${o.invoice_number||o.id}`;c.innerHTML=renderDetail(o,cm.comments||[],rf.refunds||[],tk.events||[],rt.return||null);if(o.order_type==='distributor_stock')loadDistributorDocuments(o.id)}catch(e){c.innerHTML=`<div class="error-text">Failed: ${e.message}</div>`}}
function closeDetail(){document.getElementById('detail-panel').classList.remove('open');document.getElementById('detail-overlay').classList.remove('open');document.body.classList.remove('no-scroll')}
function renderDetail(o,comments,refunds,trackingEvents,returnData){const a=o.shipping_address||{},items=Array.isArray(o.items)?o.items:[],dt=new Date(o.created_at).toLocaleString('en-GB'),tr=refunds.reduce((s,r)=>s+r.amount,0);
currentDetailOrderLabels=o.labels||[];currentDetailOrderId=o.id;
let h=`<div class="detail-section"><h3>Order Info</h3><div class="detail-row"><span class="label">Status</span><span class="value"><span class="status-badge status-${o.status}">${formatStatus(o.status)}</span></span></div><div class="detail-row"><span class="label">Date</span><span class="value">${dt}</span></div><div class="detail-row"><span class="label">Email</span><span class="value">${escHtml(o.customer_email)}</span></div><div class="detail-row"><span class="label">Shipping Method</span><span class="value">${escHtml(o.shipping_method||'N/A')}</span></div><div class="detail-row"><span class="label">Labels</span><span class="value" style="display:flex;flex-wrap:wrap;gap:4px;align-items:center">${(o.labels||[]).map(l=>`<span class="order-label" style="background:${labelColor(l)};cursor:pointer" onclick="removeLabel(${o.id},'${l}')" title="Click to remove">${escHtml(l)} &times;</span>`).join('')}<button class="btn btn-sm btn-secondary" onclick="addLabel(${o.id})" style="padding:2px 8px;font-size:11px">+ Add</button></span></div></div>`;
h+=`<div class=\"detail-section\"><h3>Shipping Address</h3><div style=\"font-size:14px;line-height:1.6\">${escHtml(a.name||o.customer_name)}<br>${a.company?escHtml(a.company)+'<br>':''}${escHtml(a.address1||'')}<br>${a.address2?escHtml(a.address2)+'<br>':''}${escHtml(a.city||'')}${a.province?', '+escHtml(a.province):''}<br>${escHtml(a.postalCode||'')}<br>${escHtml(a.country||'')}${a.phone?'<br>'+escHtml(a.phone):''}</div><div style=\"margin-top:10px\"><button class=\"btn btn-sm btn-secondary\" onclick=\"editOrderInfo(${o.id})\">Edit Order Info</button></div></div>`;
h+=`<div class="detail-section"><h3>Items</h3>${items.map(i=>`<div class="item-row"><span>${escHtml(i.name)} x${i.quantity}${i.preorderQuantity?` <span class="order-label" style="background:${labelColor('preorder')}">Pre-order x${i.preorderQuantity}, ships ${formatShipDate(i.preorderShipDate)}</span>`:''}</span><span>&pound;${parseFloat(i.totalPrice||i.price*i.quantity).toFixed(2)}</span></div>`).join('')}${(o.discount_code||Number(o.discount_amount)>0)?`<div class="item-row" style="color:#2f855a;border-top:1px solid #e2e8f0;margin-top:8px;padding-top:8px"><span>Discount${o.discount_code?` (${escHtml(o.discount_code)})`:""}</span><span>-&pound;${parseFloat(o.discount_amount||0).toFixed(2)}</span></div>`:""}<div class="item-row" style="border-top:1px solid #e2e8f0;margin-top:8px;padding-top:8px"><span>Shipping</span><span>&pound;${parseFloat(o.shipping_fees||0).toFixed(2)}</span></div><div class="item-row" style="font-weight:700;font-size:16px"><span>Total</span><span>&pound;${parseFloat(o.total).toFixed(2)}</span></div>${tr>0?`<div class="item-row" style="color:#e53e3e"><span>Total Refunded</span><span>-&pound;${tr.toFixed(2)}</span></div>`:''}</div>`;
if(o.order_type==='distributor_stock')h+=renderDistributorOrderDetails(o);
if(o.label_url||o.tracking_number){
    h+=`<div class="detail-section"><h3>Shipping Label</h3>
        <div class="detail-row"><span class="label">Tracking</span><span class="value">${escHtml(o.tracking_number||'N/A')}
        <button class="btn btn-sm btn-secondary" onclick="setManualTracking(${o.id})" style="padding:2px 8px;font-size:11px;margin-left:8px">Edit</button></span></div>
        ${o.label_url ? `<div style="margin-top:8px"><a href="${escHtml(o.label_url)}" target="_blank" rel="noopener noreferrer" class="label-link">View / Print Label</a></div>` : ''}
    </div>`;
}
h+=renderReshipDetails(o);
if(trackingEvents&&trackingEvents.length>0){h+=`<div class="detail-section"><h3>Tracking Timeline</h3><div class="tracking-timeline">`;trackingEvents.forEach((evt,i)=>{const isLast=i===trackingEvents.length-1;const statusCls={'DELIVERED':'tracking-delivered','TRANSIT':'tracking-transit','PRE_TRANSIT':'tracking-pre','RETURNED':'tracking-returned','FAILURE':'tracking-failure'}[evt.status]||'tracking-unknown';const loc=[evt.location_city,evt.location_state,evt.location_country].filter(Boolean).join(', ');const evtDate=evt.status_date?new Date(evt.status_date).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';h+=`<div class="tracking-event${isLast?' tracking-latest':''}"><div class="tracking-dot ${statusCls}"></div><div class="tracking-line"></div><div class="tracking-info"><div class="tracking-status-row"><span class="tracking-badge ${statusCls}">${escHtml(evt.status)}</span><span class="tracking-date">${evtDate}</span></div><div class="tracking-details">${escHtml(evt.status_details||evt.substatus_text||'')}</div>${loc?`<div class="tracking-location">${escHtml(loc)}</div>`:''}</div></div>`});h+=`</div></div>`}
if(refunds.length>0){h+=`<div class="detail-section"><h3>Refund History</h3>`;refunds.forEach(r=>{const rd=new Date(r.created_at).toLocaleString('en-GB');h+=`<div class="detail-row"><span class="label">&pound;${r.amount.toFixed(2)}${r.comment?' - '+escHtml(r.comment):''}</span><span class="value" style="font-size:12px;color:#a0aec0">${rd}</span></div>`});h+=`</div>`}
h+=`<div class="detail-section"><h3>Comments</h3><div class="comment-list" id="cl-${o.id}">`;if(comments.length===0)h+='<div style="color:#a0aec0;font-size:13px">No comments yet</div>';comments.forEach(c=>{const cd=new Date(c.created_at).toLocaleString('en-GB');h+=`<div class="comment-item">${escHtml(c.comment)}<div class="comment-date">${cd}</div></div>`});h+=`</div><div class="comment-input-row"><input type="text" id="ci-${o.id}" placeholder="Add a comment..." onkeypress="if(event.key==='Enter')addComment(${o.id})"><button class="btn btn-sm btn-primary" onclick="addComment(${o.id})">Post</button></div></div>`;
// Return section
if(returnData)h+=renderReturnSection(o,returnData);
h+=`<div class=\"action-bar\"><button class=\"btn btn-secondary\" onclick=\"printInvoice(${o.id})\"><svg fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" viewBox=\"0 0 24 24\" style=\"width:14px;height:14px;vertical-align:-2px;margin-right:4px\"><path d=\"M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6v-8z\"/></svg>Print Invoice</button>`;if(!o.label_url&&o.status!=='cancelled'&&o.status!=='refunded'){h+=`<button class=\"btn btn-secondary\" onclick=\"triggerLabelUpload(${o.id})\">Upload Label PDF</button><input type=\"file\" id=\"label-file-${o.id}\" accept=\"application/pdf\" style=\"display:none\" onchange=\"uploadLabelFile(${o.id})\">`;if(!o.tracking_number){h+=`<button class=\"btn btn-primary\" onclick=\"fetchRates(${o.id},this)\">Create 4x6 Shipping Label</button>`;h+=`<button class=\"btn btn-secondary\" onclick=\"setManualTracking(${o.id})\">Set Tracking Number</button>`}}if(o.status==='label_created')h+=`<button class=\"btn btn-success\" onclick=\"updateStatus(${o.id},'shipped')\">Mark as Shipped</button>`;if(o.status==='shipped')h+=`<button class=\"btn btn-secondary\" onclick=\"updateStatus(${o.id},'completed')\">Mark as Completed</button>`;if(o.status!=='cancelled'&&o.status!=='refunded'){h+=`<button class=\"btn btn-danger\" onclick=\"toggleRefund(${o.id})\">Issue Refund</button>`;if((o.status==='shipped'||o.status==='completed')&&!returnData)h+=`<button class=\"btn btn-secondary\" onclick=\"initiateReturn(${o.id})\">Initiate Return</button>`;h+=`<button class=\"btn btn-secondary\" onclick=\"confirmCancel(${o.id},${o.order_type==='distributor_stock'})\">Cancel Order</button>`}if(o.archived)h+=`<button class=\"btn btn-secondary\" onclick=\"archiveOrder(${o.id},false)\">Unarchive</button>`;else h+=`<button class=\"btn btn-secondary\" onclick=\"archiveOrder(${o.id},true)\">Archive</button>`;h+=`</div>`;
h+=`<div class=\"detail-section\"><h3>Customer Emails</h3><div style=\"display:flex;gap:8px;flex-wrap:wrap\"><button class=\"btn btn-sm btn-secondary\" onclick=\"sendOrderEmail(${o.id},'tracking')\">${o.tracking_number?'Send Tracking Email':'No Tracking Set'}</button><button class=\"btn btn-sm btn-secondary\" onclick=\"sendOrderEmail(${o.id},'shipped')\">Send Shipped Email</button><button class=\"btn btn-sm btn-secondary\" onclick=\"sendOrderEmail(${o.id},'confirmation')\">Resend Confirmation</button></div></div>`;
h+=`<div class="refund-form" id="rf-${o.id}"><label>Refund Amount (&pound;)</label><input type="number" id="ra-${o.id}" step="0.01" min="0.01" max="${o.total}" value="${o.total}"><label>Reason (optional)</label><textarea id="rr-${o.id}" placeholder="Reason for refund..."></textarea><div id="re-${o.id}" class="error-text" style="margin-bottom:8px"></div><div style="display:flex;gap:8px"><button class="btn btn-danger" onclick="submitRefund(${o.id})">Confirm Refund</button><button class="btn btn-secondary" onclick="toggleRefund(${o.id})">Cancel</button></div></div>`;
h+=`<div id="rates-container"></div>`;return h}

async function addComment(id){if(exampleReadOnly())return;const i=document.getElementById(`ci-${id}`);const t=i.value.trim();if(!t)return;i.disabled=true;try{await storeApi(`/api/orders/${id}/comments`,'POST',{comment:t});openDetail(id)}catch(e){alert('Failed: '+e.message)}i.disabled=false}
function toggleRefund(id){document.getElementById(`rf-${id}`).classList.toggle('open')}
async function submitRefund(id){if(exampleReadOnly())return;const amt=parseFloat(document.getElementById(`ra-${id}`).value);const cmt=document.getElementById(`rr-${id}`).value.trim();const err=document.getElementById(`re-${id}`);err.textContent='';if(!amt||amt<=0){err.textContent='Enter a valid amount';return}try{const r=await storeApi(`/api/orders/${id}/refund`,'POST',{amount:amt,comment:cmt});if(r.error){err.textContent=r.error;return}openDetail(id);loadOrders()}catch(e){err.textContent='Failed: '+e.message}}
async function confirmCancel(id,distributor=false){if(exampleReadOnly())return;if(!confirm(distributor?'Cancel this distributor order and remove it from sales analytics?':'Are you sure you want to cancel this order? This will issue a full refund and restore inventory.'))return;try{const r=await storeApi(`/api/orders/${id}/cancel`,'POST');if(r.error){alert(r.error);return}closeDetail();loadOrders()}catch(e){alert('Failed: '+e.message)}}
async function fetchRates(id, button, reship = false) {
    if(exampleReadOnly())return;
    const container = document.getElementById('rates-container');
    const weightInput = document.getElementById(`distributor-label-weight-${id}`);
    if(weightInput && !weightInput.reportValidity())return;
    const options = reship || weightInput ? {
        ...(reship ? {reship: true} : {}),
        ...(weightInput ? {parcelWeight: weightInput.valueAsNumber} : {})
    } : null;
    container.innerHTML='<div class="loading"><div class="spinner"></div>Fetching rates...</div>';
    if(reship)container.scrollIntoView({block:'nearest'});
    if(button)button.disabled=true;
    if(weightInput)weightInput.disabled=true;
    try{
        const result=await storeApi(`/api/orders/${id}/rates`,'POST',options);
        if(result.error)throw new Error(result.error);
        if(!result.rates?.length){
            container.textContent='No rates available.';
            return;
        }
        container.innerHTML=`<div class="detail-section" style="margin-top:20px"><h3>${reship?'Select Reship Service':'Select Shipping Service'}</h3></div>`;
        const services = container.firstElementChild;
        result.rates.forEach(rate=>{
            const option = document.createElement(reship ? 'button' : 'div');
            if(reship)option.type='button';
            option.className='rate-option';
            option.innerHTML=`<div><div class="rate-name">${escHtml(rate.provider)} - ${escHtml(rate.serviceName)}</div>
                <div class="rate-days">${rate.estimatedDays ? rate.estimatedDays+' day(s)' : ''} ${escHtml(rate.durationTerms)}</div></div>
                <div class="rate-price">${formatReturnRate(rate)}</div>`;
            option.addEventListener('click',()=>{
                if(reship && !confirm(`Buy new postage for ${formatReturnRate(rate)} using FPVGate's Shippo account? The new tracking number will be emailed to the customer.`))return;
                purchaseLabel(id,rate.objectId,reship ? {
                    reship:true, reshipVersion:result.reshipVersion,
                    shipmentId:result.shipmentId, parcelWeight:result.parcelWeight
                } : {});
            });
            services.append(option);
        });
    }catch(error){
        container.textContent=error.message;
    }finally{
        if(button)button.disabled=false;
        if(weightInput)weightInput.disabled=false;
    }
}

function renderReshipDetails(order) {
    const history = order.shipping_history || [];
    const previous = history.length ? `<div class="detail-section"><h3>Previous Shipments</h3>
        ${history.map(shipment => `<div class="detail-row">
            <span class="label">${escHtml(shipment.previous_tracking_number || 'Tracking unavailable')}</span>
            ${shipment.previous_label_url ? `<a class="label-link" href="${escHtml(shipment.previous_label_url)}" target="_blank" rel="noopener">View Previous Label</a>` : ''}
        </div>`).join('')}</div>` : '';
    if(order.reship_pending) {
        return previous + '<p class="error-text">A reship label purchase is pending or needs verification. Check Shippo before buying another label.</p>';
    }
    if(!['label_created','shipped','completed'].includes(order.status) || !(order.label_url || order.tracking_number))return previous;
    return previous + `<div class="action-bar">
        <button class="btn btn-secondary" onclick="fetchRates(${order.id},this,true)">Reship Order</button>
    </div>`;
}
async function purchaseLabel(id, rateId, reshipOptions = {}) {
    if(exampleReadOnly())return;
    const container = document.getElementById('rates-container');
    container.innerHTML='<div class="loading"><div class="spinner"></div>Purchasing label...</div>';
    try {
        const label = await storeApi('/api/orders/'+id+'/label','POST',{
            rateId, labelFileType:'PDF_4x6', ...reshipOptions
        });
        if(label.error)throw new Error(label.error);
        if(reshipOptions.reship) {
            if(container.isConnected)await openDetail(id);
            loadOrders();
            return;
        }
        container.innerHTML=`<div class="detail-section" style="margin-top:20px">
            <h3 class="success-text">4x6 Label Created</h3>
            <div class="detail-row"><span class="label">Tracking</span><span class="value">${escHtml(label.trackingNumber)}</span></div>
            <div style="margin-top:12px"><a href="${escHtml(label.labelUrl)}" target="_blank" rel="noopener" class="btn btn-primary">View / Print 4x6 Label</a></div>
        </div>`;
        loadOrders();
    } catch(error) {
        container.textContent = error.message;
    }
}
async function updateStatus(id,s){if(exampleReadOnly())return;try{await storeApi(`/api/orders/${id}/status`,'PUT',{status:s});closeDetail();loadOrders()}catch(e){alert('Failed: '+e.message)}}
async function setManualTracking(id){if(exampleReadOnly())return;const tn=prompt('Enter tracking number:');if(!tn)return;const trimmed=tn.trim();if(!trimmed)return;try{await storeApi(`/api/orders/${id}/status`,'PUT',{status:'label_created',trackingNumber:trimmed});openDetail(id);loadOrders()}catch(e){alert('Failed: '+e.message)}}
function openEditOrderModal(order){const a=order.shipping_address||{};document.getElementById('edit-order-id').value=order.id;document.getElementById('edit-order-customer-name').value=order.customer_name||a.name||'';document.getElementById('edit-order-customer-email').value=order.customer_email||a.email||'';document.getElementById('edit-order-phone').value=a.phone||order.phone||'';document.getElementById('edit-order-company').value=a.company||'';document.getElementById('edit-order-address1').value=a.address1||a.street1||'';document.getElementById('edit-order-address2').value=a.address2||a.street2||'';document.getElementById('edit-order-city').value=a.city||'';document.getElementById('edit-order-province').value=a.province||a.state||'';document.getElementById('edit-order-postal-code').value=a.postalCode||a.zip||'';document.getElementById('edit-order-country').value=(a.country||a.countryCode||'GB').toUpperCase();document.getElementById('edit-order-error').textContent='';const submitBtn=document.getElementById('edit-order-submit');submitBtn.disabled=false;submitBtn.textContent='Save Changes';document.getElementById('edit-order-modal').classList.add('open');window.setTimeout(()=>document.getElementById('edit-order-customer-name').focus(),0)}
function closeEditOrderModal(){document.getElementById('edit-order-modal').classList.remove('open');document.getElementById('edit-order-error').textContent='';const submitBtn=document.getElementById('edit-order-submit');submitBtn.disabled=false;submitBtn.textContent='Save Changes'}
async function submitEditOrder(event){if(event)event.preventDefault();if(exampleReadOnly())return;const orderId=document.getElementById('edit-order-id').value;const customerName=document.getElementById('edit-order-customer-name').value.trim();const customerEmail=document.getElementById('edit-order-customer-email').value.trim();const phone=document.getElementById('edit-order-phone').value.trim();const company=document.getElementById('edit-order-company').value.trim();const address1=document.getElementById('edit-order-address1').value.trim();const address2=document.getElementById('edit-order-address2').value.trim();const city=document.getElementById('edit-order-city').value.trim();const province=document.getElementById('edit-order-province').value.trim();const postalCode=document.getElementById('edit-order-postal-code').value.trim();const country=document.getElementById('edit-order-country').value.trim().toUpperCase();const err=document.getElementById('edit-order-error');const submitBtn=document.getElementById('edit-order-submit');err.textContent='';if(!customerName||!customerEmail||!address1||!city||!postalCode||!country){err.textContent='Name, email, address line 1, city, postal code, and country code are required.';return}if(country.length!==2){err.textContent='Country code must be a 2-letter code (for example, GB or US).';return}submitBtn.disabled=true;submitBtn.textContent='Saving...';try{const response=await storeApi(`/api/orders/${orderId}`,'PUT',{customer_name:customerName,customer_email:customerEmail,phone,shipping_address:{name:customerName,company,address1,address2,city,province,postalCode,country,phone,email:customerEmail}});if(response.error){err.textContent=response.error;return}closeEditOrderModal();await openDetail(Number(orderId));loadOrders()}catch(e){err.textContent='Failed: '+e.message}finally{submitBtn.disabled=false;submitBtn.textContent='Save Changes'}}
async function editOrderInfo(id){if(exampleReadOnly())return;try{const order=await storeApi(`/api/orders/${id}`);if(order.error){alert(order.error);return}openEditOrderModal(order)}catch(e){alert('Failed: '+e.message)}}
function triggerLabelUpload(id){document.getElementById('label-file-'+id).click()}
async function uploadLabelFile(id){if(exampleReadOnly())return;const file=document.getElementById('label-file-'+id).files[0];if(!file)return;const c=document.getElementById('rates-container');c.innerHTML='<div class="loading"><div class="spinner"></div>Uploading label...</div>';const fd=new FormData();fd.append('label',file);try{const r=await fetch(`${STORE_API}/api/orders/${id}/upload-label`,{method:'POST',headers:{'Authorization':`Bearer ${adminToken}`},body:fd});const d=await r.json();if(d.error){c.innerHTML=`<div class="error-text">${escHtml(d.error)}</div>`;return}openDetail(id);loadOrders()}catch(e){c.innerHTML=`<div class="error-text">Failed: ${e.message}</div>`}}
async function sendOrderEmail(id,type){if(exampleReadOnly())return;const btn=event.target;btn.disabled=true;btn.textContent='Sending...';try{const r=await storeApi(`/api/orders/${id}/send-email`,'POST',{type});if(r.error){alert(r.error);return}alert('Email sent to '+r.sentTo)}catch(e){alert('Failed: '+e.message)}finally{btn.disabled=false;openDetail(id)}}
async function initiateReturn(id){if(exampleReadOnly())return;const reason=prompt('Reason for return:');if(reason===null)return;try{const r=await storeApi(`/api/orders/${id}/return`,'POST',{reason});if(r.error){alert(r.error);return}openDetail(id)}catch(e){alert('Failed: '+e.message)}}
async function fetchReturnRates(id){if(exampleReadOnly())return;const c=document.getElementById('rates-container');c.innerHTML='<div class="loading"><div class="spinner"></div>Fetching return rates...</div>';try{const d=await storeApi(`/api/orders/${id}/return/rates`,'POST');if(!d.rates||d.rates.length===0){c.innerHTML='<div class="error-text">No return rates available.</div>';return}let h='<div class="detail-section" style="margin-top:20px"><h3>Select Return Shipping Service (paid by FPVGate)</h3>';d.rates.forEach(r=>{h+=`<div class="rate-option" onclick="purchaseReturnLabel(${id},'${r.objectId}')"><div><div class="rate-name">${escHtml(r.provider)} - ${escHtml(r.serviceName)}</div><div class="rate-days">${r.estimatedDays?r.estimatedDays+' day(s)':''} ${escHtml(r.durationTerms)}</div></div><div class="rate-price">${formatReturnRate(r)}</div></div>`});h+='</div>';c.innerHTML=h}catch(e){c.innerHTML=`<div class="error-text">Failed: ${e.message}</div>`}}
async function updateReturnStatus(id,s){if(exampleReadOnly())return;const confirmMsg=s==='refunded'?'Process refund and restore inventory for this return?':`Update return status to "${s}"?`;if(!confirm(confirmMsg))return;try{const r=await storeApi(`/api/orders/${id}/return/status`,'PUT',{status:s});if(r.error){alert(r.error);return}openDetail(id);loadOrders()}catch(e){alert('Failed: '+e.message)}}
async function loadLiveStats(){try{const d=await analyticsApi('/stats/live');document.getElementById('live-total-viewers').textContent=d.total_active_viewers||0;document.getElementById('live-store-visitors').textContent=d.active_store_visitors||0;document.getElementById('live-cart-users').textContent=d.active_cart_users||0;document.getElementById('live-conversion').textContent=(d.conversion_rate_30d||'0.00')+'%';document.getElementById('live-conversion-detail').textContent=`${d.orders_30d||0} orders / ${d.store_visitors_30d||0} store visitors`;const gt=document.getElementById('geo-table');document.getElementById('geo-loading').style.display='none';const geo=d.geo_breakdown||[];if(geo.length===0)gt.innerHTML='<div style="color:#a0aec0;padding:20px;text-align:center">No visitor data yet</div>';else gt.innerHTML=geo.map(g=>`<div class="country-row"><div class="country-name"><span class="country-flag">${countryFlag(g.country)}</span><span>${g.country}</span></div><span>${g.visitors} visitor${g.visitors!==1?'s':''}</span></div>`).join('');gt.style.display='block';const hb=document.getElementById('hourly-body');document.getElementById('hourly-loading').style.display='none';const ht=document.getElementById('hourly-table');const hr=d.hourly_activity||[];if(hr.length===0)hb.innerHTML='<tr><td colspan="4" style="text-align:center;color:#a0aec0">No activity data</td></tr>';else hb.innerHTML=hr.map(h=>{const hour=h.hour.split(' ')[1]||h.hour;return`<tr><td>${hour}</td><td>${h.unique_visitors}</td><td>${h.store_views}</td><td>${h.cart_adds}</td></tr>`}).join('');ht.style.display='table';const cp=document.getElementById('cartprod-loading');const ct=document.getElementById('cartprod-table');const cb=document.getElementById('cartprod-body');const tp=d.top_cart_products||[];if(cp)cp.style.display='none';if(tp.length===0&&cb)cb.innerHTML='<tr><td colspan=3 style=text-align:center;color:#a0aec0>No cart products yet</td></tr>';else if(cb)cb.innerHTML=tp.map(p=>'<tr><td><strong>'+escHtml(p.product_name||p.product_id)+'</strong></td><td>'+p.user_count+'</td><td>'+p.add_count+'</td></tr>').join('');if(ct)ct.style.display='table'}catch(e){console.error('Live stats failed:',e);document.getElementById('geo-loading').innerHTML='<div class="error-text">Failed to load live stats</div>'}}

async function loadInventory(){const ld=document.getElementById('inventory-loading'),tb=document.getElementById('inventory-table'),em=document.getElementById('inventory-empty');ld.style.display='block';tb.style.display='none';em.style.display='none';try{const d=await storeApi('/api/inventory');const pr=d.products||[];ld.style.display='none';if(pr.length===0){em.style.display='block';return}tb.style.display='table';const bd=document.getElementById('inventory-body');bd.innerHTML='';let lc=0;pr.forEach(p=>{const low=p.stock_quantity<=p.low_stock_threshold;if(low)lc++;const tr=document.createElement('tr');const archived=!p.active;tr.style.opacity=archived?'0.5':'1';tr.innerHTML=`<td><strong>${escHtml(p.product_name)}</strong><br><span style="font-size:11px;color:#a0aec0">${escHtml(p.product_id)}</span><br><small>${p.publication_status==='draft'?'Draft':p.publication_status==='scheduled'&&new Date(p.release_at)>new Date()?'Scheduled: '+escHtml(new Date(p.release_at).toLocaleString()):'Published'}</small></td><td>${escHtml(p.sku||'-')}</td><td><div class="stock-edit-row"><input type="number" id="si-${p.product_id}" value="${p.stock_quantity}"><button class="btn btn-sm btn-primary" onclick="saveStock('${escHtml(p.product_id)}')">Save</button></div>${low&&!p.preorder_enabled?'<div style="color:#e53e3e;font-size:11px;margin-top:4px">Low stock</div>':''}${p.preorder_enabled?`<div style="color:#4299e1;font-size:11px;margin-top:4px;font-weight:600">Pre-order on, ships ${formatShipDate(p.preorder_ship_date)}</div><div style="color:#718096;font-size:11px">${preorderSummary(p.stock_quantity,p.preorder_limit||0)}</div>${p.preorder_ship_date&&p.preorder_ship_date<new Date().toISOString().slice(0,10)?'<div style="color:#e53e3e;font-size:11px">Ship date has passed</div>':''}`:(p.stock_quantity<0?`<div style="color:#e53e3e;font-size:11px">${-p.stock_quantity} pre-ordered, still owed</div>`:'')}</td><td>${p.low_stock_threshold}</td><td><button class="btn btn-sm btn-secondary" onclick="editProduct('${escHtml(p.product_id)}')">Edit</button> <button class="btn btn-sm btn-secondary" onclick="viewLog('${escHtml(p.product_id)}','${escHtml(p.product_name)}')">History</button> <button class="btn btn-sm ${archived?'btn-success':'btn-secondary'}" onclick="archiveProduct('${escHtml(p.product_id)}',${archived})">${archived?'Restore':'Archive'}</button> <button class="btn btn-sm btn-danger" onclick="deleteProduct('${escHtml(p.product_id)}','${escHtml(p.product_name)}')">Delete</button></td>`;bd.appendChild(tr)});const b=document.getElementById('low-stock-badge');if(lc>0){b.textContent=lc;b.style.display='inline'}else b.style.display='none'}catch(e){ld.innerHTML=`<div class="error-text">Failed: ${e.message}</div>`}}
async function saveStock(pid){if(exampleReadOnly())return;const q=parseInt(document.getElementById(`si-${pid}`).value);const reason=prompt('Reason for stock change (optional):')||'Manual adjustment';try{const r=await storeApi(`/api/inventory/${encodeURIComponent(pid)}`,'PUT',{stock_quantity:q,reason});if(r.error){alert(r.error);return}loadInventory()}catch(e){alert('Failed: '+e.message)}}
async function viewLog(pid,name){const card=document.getElementById('stock-log-card'),ct=document.getElementById('stock-log-content');document.getElementById('stock-log-title').textContent='Stock History: '+name;card.style.display='block';ct.innerHTML='<div class="loading"><div class="spinner"></div>Loading...</div>';try{const d=await storeApi(`/api/inventory/${encodeURIComponent(pid)}/log`);const log=d.log||[];if(log.length===0){ct.innerHTML='<div style="color:#a0aec0;text-align:center;padding:20px">No changes recorded</div>';return}ct.innerHTML=log.map(l=>{const dt=new Date(l.created_at).toLocaleString('en-GB');const cls=l.change_amount>=0?'log-change-pos':'log-change-neg';const sign=l.change_amount>=0?'+':'';return`<div class="log-entry"><div><span class="${cls}">${sign}${l.change_amount}</span> - ${escHtml(l.reason||'No reason')}</div><div class="log-date">${dt}</div></div>`}).join('')}catch(e){ct.innerHTML=`<div class="error-text">Failed: ${e.message}</div>`}}
function openAddProductModal(){if(exampleReadOnly())return;document.getElementById('add-product-modal').classList.add('open');document.body.classList.add('no-scroll')}
let newProductImages = [], addingProduct = false, createdProductId = null;
function closeAddProductModal(){if(addingProduct)return;document.getElementById('add-product-modal').classList.remove('open');document.getElementById('add-product-error').textContent='';document.body.classList.remove('no-scroll')}
function updateNewPreorderFields(){document.getElementById('new-preorder-fields').hidden=!document.getElementById('new-product-preorder').checked}
function renderNewProductImages(){
    document.getElementById('new-img-count').textContent='('+newProductImages.length+'/8)';
    document.getElementById('new-img-gallery').innerHTML=newProductImages.map((image,i)=>'<div class="img-thumb"><img src="'+image.url+'" alt="Selected product image"><button type="button" class="img-delete" aria-label="Remove image '+(i+1)+'" onclick="removeNewProductImage('+i+')">&times;</button>'+(i===0?'<span class="img-badge">Main</span>':'<button type="button" class="img-badge" onclick="makeNewMainImage('+i+')">Make main</button>')+'</div>').join('');
}
function selectNewProductImages(){
    const input=document.getElementById('new-img-file'),err=document.getElementById('add-product-error');
    if(addingProduct){input.value='';return}
    err.textContent='';
    for(const file of input.files){
        if(!file.type.startsWith('image/')){err.textContent='Please select image files only';continue}
        if(newProductImages.length>=8){err.textContent='Maximum 8 images per product';break}
        newProductImages.push({file,url:URL.createObjectURL(file)});
    }
    input.value='';renderNewProductImages();
}
function removeNewProductImage(index){if(addingProduct)return;URL.revokeObjectURL(newProductImages[index].url);newProductImages.splice(index,1);renderNewProductImages()}
async function sendProductImage(pid,file){
    let upload;try{upload=typeof normaliseProductImage==='function'?await normaliseProductImage(file):file}catch(e){upload=file}
    const fd=new FormData();fd.append('image',upload);
    const response=await fetch(STORE_API+'/api/inventory/'+encodeURIComponent(pid)+'/images',{method:'POST',headers:{'Authorization':'Bearer '+adminToken},body:fd});
    const data=await response.json();
    if(!response.ok||data.error||!data.key)throw new Error(data.error||'Image upload failed ('+response.status+')');
    return data.key;
}
async function addProduct(){
    if(exampleReadOnly()||addingProduct)return;
    if(!validateReleaseFields('new'))return;
    const value=id=>document.getElementById('new-product-'+id).value.trim();
    const err=document.getElementById('add-product-error'),button=document.getElementById('add-product-submit');
    const enabled=document.getElementById('new-product-preorder').checked;
    const shipDate=value('preorder-date'),limit=Number(value('preorder-limit'));
    err.textContent='';
    if(!createdProductId){
        if(!value('id')||!value('name')){err.textContent='Product ID and Name are required';return}
        if(!(Number(value('price'))>0)){err.textContent='Price is required';return}
        if(enabled&&!shipDate){err.textContent='Set a ship date before enabling pre-orders';return}
        if(enabled&&(!Number.isInteger(limit)||limit<=0)){err.textContent='Set a positive pre-order quantity';return}
    }
    addingProduct=true;button.disabled=true;button.textContent='Adding product...';
    const inputs=[...document.querySelectorAll('#add-product-modal input, #add-product-modal textarea, #add-product-modal select')];
    try{
        inputs.forEach(input=>input.disabled=true);
        if(!createdProductId){
            const result=await storeApi('/api/inventory','POST',{
                product_id:value('id'),product_name:value('name'),sku:value('sku')||null,price:Number(value('price')),
                description:value('desc')||null,short_description:value('short-desc')||null,long_description:value('long-desc')||null,
                image_url:value('image')||null,stock_quantity:parseInt(value('stock'),10)||0,
                low_stock_threshold:parseInt(value('threshold'),10)||5,unit_cost:Number(value('unit-cost'))||0,
                category:value('category')||'fpvgate',featured:document.getElementById('new-product-featured').checked,
                ...readReleaseFields('new'),preorder_enabled:enabled,preorder_ship_date:enabled?shipDate:null,preorder_limit:enabled?limit:0
            });
            if(result.error)throw new Error(result.error);
            createdProductId=value('id');
        }
        while(newProductImages.length){
            button.textContent='Uploading images ('+newProductImages.length+' left)...';
            await sendProductImage(createdProductId,newProductImages[0].file);
            URL.revokeObjectURL(newProductImages[0].url);newProductImages.shift();renderNewProductImages();
        }
        createdProductId=null;
        document.getElementById('new-variant-rows').replaceChildren();document.getElementById('new-variant-fields').hidden=true;
        inputs.forEach(input=>{input.disabled=false;if(input.type==='checkbox')input.checked=false;else input.value=input.defaultValue||''});
        document.getElementById('new-product-category').value='fpvgate';updateNewPreorderFields();
        addingProduct=false;closeAddProductModal();loadInventory();
    }catch(e){
        err.textContent=(createdProductId?'Product created, but image upload failed: ':'Failed: ')+e.message+(createdProductId?' Retry to upload the remaining images.':'');
        if(createdProductId)loadInventory();
    }finally{
        if(!createdProductId)inputs.forEach(input=>input.disabled=false);
        addingProduct=false;button.disabled=false;button.textContent=createdProductId?'Retry Image Uploads':'Add Product';
    }
}
let flasherCharts={};let flasherDateRange=7;
function setFlasherDateFilter(days,btn){flasherDateRange=days;document.querySelectorAll('#section-flasherstats .filter-btn').forEach(b=>b.classList.remove('active'));btn.classList.add('active');loadFlasherStats()}
async function loadFlasherStats(){const ld=document.getElementById('flasher-loading'),ct=document.getElementById('flasher-content');ld.style.display='block';ct.style.display='none';try{const daysParam=flasherDateRange==='all'?'':'?days='+flasherDateRange;const data=await analyticsApi('/stats/detailed'+daysParam);renderFlasherStats(data);ld.style.display='none';ct.style.display='block'}catch(e){ld.innerHTML=`<div class="error-text">Failed to load: ${e.message}</div>`}}
function renderFlasherStats(d){document.getElementById('fl-total-events').textContent=(d.total_events||0).toLocaleString();document.getElementById('fl-unique-users').textContent=(d.unique_users_30d||0).toLocaleString();document.getElementById('fl-new-users').textContent=(d.new_users_30d||0).toLocaleString();document.getElementById('fl-returning-users').textContent=(d.returning_users_30d||0).toLocaleString();if(d.success_rate){document.getElementById('fl-success-rate').textContent=d.success_rate.rate;document.getElementById('fl-total-flashes').textContent=(d.success_rate.successes||0).toLocaleString()}createFlWorldMap(d.country_stats||[]);createFlActivityChart(d.recent_activity||[]);createFlBoardChart(d.board_stats||[]);createFlVersionChart(d.version_stats||[]);createFlFlashChart(d.flash_events||[]);createFlRecencyChart(d.users_by_recency||[]);renderFlErrorTable(d.common_errors||[]);renderFlApiTable(d.firmware_api||{})}
function renderFlApiTable(a){const b=document.querySelector('#fl-api-table tbody');if(!b)return;const rows=a.by_source||[];b.innerHTML=rows.length?rows.map(r=>`<tr><td><strong>${escHtml(r.source)}</strong></td><td>${Number(r.downloads||0).toLocaleString()}</td><td>${Number(r.users||0).toLocaleString()}</td><td>${Number(r.started||0)}</td><td>${Number(r.completed||0)}</td><td>${Number(r.failed||0)}</td></tr>`).join(''):'<tr><td colspan="6" style="text-align:center;color:#a0aec0">No tool downloads yet</td></tr>';const v=(a.by_version||[]).map(x=>`${x.version} (${x.count})`).join(', ');document.getElementById('fl-api-versions').textContent=v?'Versions: '+v:''}
async function createFlWorldMap(countries){const ctx=document.getElementById('fl-world-map');if(flasherCharts.map)flasherCharts.map.destroy();try{const r=await fetch('https://unpkg.com/world-atlas@2/countries-110m.json');const w=await r.json();const feat=ChartGeo.topojson.feature(w,w.objects.countries).features;const iso={'840':'US','826':'GB','124':'CA','036':'AU','276':'DE','250':'FR','528':'NL','380':'IT','724':'ES','752':'SE','578':'NO','208':'DK','246':'FI','616':'PL','203':'CZ','056':'BE','040':'AT','756':'CH','372':'IE','554':'NZ','392':'JP','410':'KR','156':'CN','356':'IN','076':'BR','484':'MX','032':'AR','702':'SG','344':'HK','158':'TW'};const cm={};countries.forEach(c=>cm[c.country]=c.count);const mx=Math.max(...countries.map(c=>c.count),1);const dv=feat.map(f=>({feature:f,value:cm[iso[f.id]]||0}));flasherCharts.map=new Chart(ctx,{type:'choropleth',data:{labels:feat.map(d=>d.properties.name),datasets:[{label:'Users',data:dv,backgroundColor:c=>{if(c.dataIndex===undefined)return'#e2e8f0';const v=c.dataset.data[c.dataIndex].value;if(v===0)return'#e2e8f0';const i=Math.min(v/mx,1);return`rgb(${Math.floor(226-160*i)},${Math.floor(232-79*i)},${Math.floor(240-15*i)})`},borderColor:'#cbd5e0',borderWidth:0.5}]},options:{responsive:true,maintainAspectRatio:false,showOutline:true,showGraticule:false,plugins:{legend:{display:false},tooltip:{callbacks:{title:t=>{const f=t[0].raw.feature;return f&&f.properties?f.properties.name:'Unknown'},label:c=>c.raw.value>0?`Users: ${c.raw.value}`:'No data'}}},scales:{projection:{axis:'x',projection:'equalEarth'}}}})}catch(e){ctx.parentElement.innerHTML='<div style="padding:40px;text-align:center;color:#a0aec0">Unable to load map</div>'}}
function createFlActivityChart(data){const ctx=document.getElementById('fl-activity-chart');if(flasherCharts.activity)flasherCharts.activity.destroy();data.sort((a,b)=>new Date(a.date)-new Date(b.date));flasherCharts.activity=new Chart(ctx,{type:'line',data:{labels:data.map(i=>i.date),datasets:[{label:'Events',data:data.map(i=>i.count),borderColor:'#4299e1',backgroundColor:'rgba(66,153,225,0.1)',fill:true,tension:0.3,pointRadius:3,borderWidth:2}]},options:{responsive:true,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,grid:{color:'#e2e8f0'}},x:{grid:{display:false}}}}})}
function createFlBoardChart(data){const ctx=document.getElementById('fl-board-chart');if(flasherCharts.board)flasherCharts.board.destroy();flasherCharts.board=new Chart(ctx,{type:'doughnut',data:{labels:data.map(i=>i.board),datasets:[{data:data.map(i=>i.count),backgroundColor:['#4299e1','#48bb78','#ed8936','#9f7aea','#f56565']}]},options:{responsive:true,plugins:{legend:{position:'bottom',labels:{padding:15,font:{size:12}}}}}})}
function createFlVersionChart(data){const ctx=document.getElementById('fl-version-chart');if(flasherCharts.version)flasherCharts.version.destroy();flasherCharts.version=new Chart(ctx,{type:'doughnut',data:{labels:data.map(i=>i.version),datasets:[{data:data.map(i=>i.count),backgroundColor:['#4299e1','#48bb78','#ed8936','#9f7aea','#f56565','#38b2ac','#f687b3']}]},options:{responsive:true,plugins:{legend:{position:'bottom',labels:{padding:15,font:{size:12}}}}}})}
function createFlFlashChart(data){const ctx=document.getElementById('fl-flash-events-chart');if(flasherCharts.flash)flasherCharts.flash.destroy();flasherCharts.flash=new Chart(ctx,{type:'bar',data:{labels:data.map(i=>i.event_name.replace('flash_','').replace('_',' ')),datasets:[{label:'Count',data:data.map(i=>i.count),backgroundColor:data.map(i=>i.event_name==='flash_complete'?'#48bb78':i.event_name==='flash_failed'?'#f56565':'#4299e1')}]},options:{responsive:true,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,grid:{color:'#e2e8f0'}},x:{grid:{display:false}}}}})}
function createFlRecencyChart(data){const ctx=document.getElementById('fl-recency-chart');if(flasherCharts.recency)flasherCharts.recency.destroy();const order=['last_day','last_week','last_month','older'];const labels={last_day:'Last 24h',last_week:'Last 7 Days',last_month:'Last 30 Days',older:'30+ Days'};const dm={};data.forEach(i=>dm[i.recency]=i.count);const od=order.map(k=>({label:labels[k],value:dm[k]||0}));flasherCharts.recency=new Chart(ctx,{type:'bar',data:{labels:od.map(i=>i.label),datasets:[{label:'Users',data:od.map(i=>i.value),backgroundColor:['#48bb78','#4299e1','#ed8936','#a0aec0']}]},options:{responsive:true,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,grid:{color:'#e2e8f0'},ticks:{precision:0}},x:{grid:{display:false}}}}})}
function renderFlErrorTable(errors){const tb=document.querySelector('#fl-error-table tbody');tb.innerHTML='';if(errors.length===0){tb.innerHTML='<tr><td colspan="5" style="text-align:center;color:#a0aec0">No errors recorded</td></tr>';return}errors.forEach(e=>{const tr=document.createElement('tr');tr.innerHTML=`<td>${escHtml(e.error_message||'Unknown')}</td><td>${escHtml(e.board||'-')}</td><td>${escHtml(e.version||'-')}</td><td class="error-text">${e.count}</td><td>${new Date(e.last_occurred).toLocaleString('en-GB')}</td>`;tb.appendChild(tr)})}
async function editProduct(pid){try{const p=await storeApi('/api/inventory/'+encodeURIComponent(pid));document.getElementById('edit-product-id').value=p.product_id;document.getElementById('edit-product-name').value=p.product_name||'';document.getElementById('edit-product-sku').value=p.sku||'';document.getElementById('edit-product-price').value=p.price||0;loadReleaseFields(p);document.getElementById('edit-product-short-desc').value=p.short_description||'';document.getElementById('edit-product-long-desc').value=p.long_description||'';document.getElementById('edit-product-desc').value=p.description||'';document.getElementById('edit-product-image').value=p.image_url||'';document.getElementById('edit-product-unit-cost').value=p.unit_cost||0;document.getElementById('edit-product-stock').value=p.stock_quantity||0;document.getElementById('edit-product-threshold').value=p.low_stock_threshold||5;const catEl=document.getElementById('edit-product-category');if(catEl)catEl.value=p.category||'fpvgate';const feEl=document.getElementById('edit-product-featured');if(feEl)feEl.checked=p.featured===1;document.getElementById('edit-product-preorder').checked=p.preorder_enabled===1;document.getElementById('edit-product-preorder-date').value=p.preorder_ship_date||'';document.getElementById('edit-product-preorder-limit').value=p.preorder_limit||0;updatePreorderFields();document.getElementById('edit-product-error').textContent='';currentEditImages=JSON.parse(p.images||'[]');renderEditImageGallery();document.getElementById('edit-product-modal').classList.add('open');document.body.classList.add('no-scroll')}catch(e){alert('Failed to load product: '+e.message)}}

function renderEditImageGallery(){const g=document.getElementById('edit-img-gallery');const cnt=document.getElementById('edit-img-count');cnt.textContent='('+currentEditImages.length+'/8)';if(currentEditImages.length===0){g.innerHTML='<div style="color:#a0aec0;font-size:13px">No images uploaded</div>';return}g.innerHTML=currentEditImages.map((key,i)=>'<div class="img-thumb"><img src="'+STORE_API+'/images/'+key+'"><button class="img-delete" onclick="deleteProductImage('+i+')">&times;</button>'+(i===0?'<span class="img-badge">Main</span>':'<button type="button" class="img-badge" onclick="makeMainImage('+i+')">Make main</button>')+'</div>').join('')}

// --- Product image normalisation ---
// Store photos arrive at whatever size the camera or supplier produced, which
// left uneven letterboxing on the shop grid and pushed multi-megapixel files to
// shoppers. Every upload is redrawn onto a white 4:3 canvas before it is sent:
// the whole photo is preserved (contained, never cropped) and the padding
// matches both the photo backgrounds and the stage colour the shop renders it
// on, so the join is invisible. Keep these values in sync with --product-ratio
// in styles.css and scripts/normalize_store_images.py.
const STORE_IMAGE_RATIO = 4 / 3;
const STORE_IMAGE_MAX_WIDTH = 1600;
const STORE_IMAGE_QUALITY = 0.9;

function normaliseProductImage(file) {
    return new Promise(function (resolve) {
        if (!file || !file.type || file.type.indexOf('image/') !== 0 || file.type === 'image/gif') {
            resolve(file);
            return;
        }
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = function () {
            URL.revokeObjectURL(url);
            const sw = img.naturalWidth, sh = img.naturalHeight;
            if (!sw || !sh) { resolve(file); return; }

            // Size the canvas so the source is contained without ever upscaling.
            let w = (sw / sh) >= STORE_IMAGE_RATIO ? sw : Math.round(sh * STORE_IMAGE_RATIO);
            w = Math.min(w, STORE_IMAGE_MAX_WIDTH);
            const h = Math.round(w / STORE_IMAGE_RATIO);

            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';

            const scale = Math.min(w / sw, h / sh);
            const dw = Math.round(sw * scale), dh = Math.round(sh * scale);
            ctx.drawImage(img, Math.round((w - dw) / 2), Math.round((h - dh) / 2), dw, dh);

            canvas.toBlob(function (blob) {
                if (!blob) { resolve(file); return; }
                const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
                resolve(new File([blob], name, { type: 'image/jpeg' }));
            }, 'image/jpeg', STORE_IMAGE_QUALITY);
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
        img.src = url;
    });
}

async function uploadProductImage(){if(exampleReadOnly())return;const pid=document.getElementById('edit-product-id').value;const file=document.getElementById('edit-img-file').files[0];const status=document.getElementById('edit-img-status');if(!file)return;if(currentEditImages.length>=8){status.textContent='Maximum 8 images';status.style.color='#e53e3e';return}status.textContent='Preparing image...';status.style.color='#4299e1';let upload;try{upload=await normaliseProductImage(file)}catch(e){upload=file}status.textContent='Uploading...';const fd=new FormData();fd.append('image',upload);try{const r=await fetch(STORE_API+'/api/inventory/'+encodeURIComponent(pid)+'/images',{method:'POST',headers:{'Authorization':'Bearer '+adminToken},body:fd});const d=await r.json();if(d.error){status.textContent=d.error;status.style.color='#e53e3e';return}currentEditImages.push(d.key);renderEditImageGallery();status.textContent='Uploaded';status.style.color='#48bb78';document.getElementById('edit-img-file').value=''}catch(e){status.textContent='Failed: '+e.message;status.style.color='#e53e3e'}}
async function deleteProductImage(index){if(exampleReadOnly())return;const pid=document.getElementById('edit-product-id').value;if(!confirm('Delete this image?'))return;try{const r=await storeApi('/api/inventory/'+encodeURIComponent(pid)+'/images/'+index,'DELETE');if(r.error){alert(r.error);return}currentEditImages.splice(index,1);renderEditImageGallery()}catch(e){alert('Failed: '+e.message)}}
// Pre-ordered units take stock_quantity below zero, so -stock is what's owed
function preorderSummary(stock,limit){const owed=Math.max(0,-stock);const left=Math.max(0,Math.min(limit,stock+limit));return owed+' pre-ordered, '+left+' pre-order place'+(left===1?'':'s')+' left'}
function formatShipDate(iso){if(!iso)return'';const d=new Date(iso+'T00:00:00Z');return isNaN(d)?iso:d.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})}
function updatePreorderFields(){const on=document.getElementById('edit-product-preorder').checked;document.getElementById('edit-preorder-fields').style.opacity=on?'1':'0.5';const stock=parseInt(document.getElementById('edit-product-stock').value)||0;const limit=parseInt(document.getElementById('edit-product-preorder-limit').value)||0;const owed=Math.max(0,-stock);let msg=on?preorderSummary(stock,limit)+'.':'';if(owed>0)msg+=(msg?' ':'')+'When the batch arrives, add the units received to the stock quantity (e.g. '+stock+' + 50 = '+(stock+50)+').';document.getElementById('edit-preorder-summary').textContent=msg}
function closeEditProductModal(){document.getElementById('edit-product-modal').classList.remove('open');document.body.classList.remove('no-scroll')}
async function saveEditProduct(){if(exampleReadOnly())return;if(!validateReleaseFields('edit'))return;const pid=document.getElementById('edit-product-id').value;const err=document.getElementById('edit-product-error');err.textContent='';const data={...readReleaseFields('edit'),product_name:document.getElementById('edit-product-name').value.trim(),sku:document.getElementById('edit-product-sku').value.trim()||null,price:parseFloat(document.getElementById('edit-product-price').value)||0,short_description:document.getElementById('edit-product-short-desc').value.trim()||null,long_description:document.getElementById('edit-product-long-desc').value.trim()||null,description:document.getElementById('edit-product-desc').value.trim()||null,image_url:document.getElementById('edit-product-image').value.trim()||null,unit_cost:parseFloat(document.getElementById('edit-product-unit-cost').value)||0,stock_quantity:parseInt(document.getElementById('edit-product-stock').value)||0,low_stock_threshold:parseInt(document.getElementById('edit-product-threshold').value)||5,reason:'Product edit',category:(document.getElementById('edit-product-category')||{}).value||'fpvgate',featured:(document.getElementById('edit-product-featured')||{}).checked,preorder_enabled:document.getElementById('edit-product-preorder').checked,preorder_ship_date:document.getElementById('edit-product-preorder-date').value||null,preorder_limit:parseInt(document.getElementById('edit-product-preorder-limit').value)||0};if(!data.product_name){err.textContent='Name is required';return}if(data.preorder_enabled&&!data.preorder_ship_date){err.textContent='Set a ships-from date to enable pre-orders';return}if(data.preorder_enabled&&data.preorder_limit<=0){err.textContent='Set a pre-order quantity to enable pre-orders';return}try{const r=await storeApi('/api/inventory/'+encodeURIComponent(pid),'PUT',data);if(r.error){err.textContent=r.error;return}closeEditProductModal();loadInventory()}catch(e){err.textContent='Failed: '+e.message}}
async function archiveProduct(pid,restore){if(exampleReadOnly())return;const action=restore?'restore':'archive';if(!confirm('Are you sure you want to '+action+' this product?'))return;try{const r=await storeApi('/api/inventory/'+encodeURIComponent(pid)+'/archive','POST',{active:!!restore});if(r.error){alert(r.error);return}loadInventory()}catch(e){alert('Failed: '+e.message)}}
async function deleteProduct(pid,name){if(exampleReadOnly())return;if(!confirm('Permanently delete '+name+'? This cannot be undone.'))return;try{const r=await storeApi('/api/inventory/'+encodeURIComponent(pid),'DELETE');if(r.error){alert(r.error);return}loadInventory()}catch(e){alert('Failed: '+e.message)}}
function filterEmails(type,btn){currentEmailFilter=type;document.querySelectorAll('#section-emails .filter-btn').forEach(b=>b.classList.remove('active'));btn.classList.add('active');loadEmails()}
async function loadEmails(){const ld=document.getElementById('emails-loading'),tb=document.getElementById('emails-table'),em=document.getElementById('emails-empty');ld.style.display='block';tb.style.display='none';em.style.display='none';try{let p='';if(currentEmailFilter)p=`?type=${currentEmailFilter}`;const d=await storeApi(`/api/emails${p}`);const emails=d.emails||[];ld.style.display='none';if(emails.length===0){em.style.display='block';return}tb.style.display='table';const bd=document.getElementById('emails-body');bd.innerHTML='';emails.forEach(e=>{const tr=document.createElement('tr');const dt=new Date(e.created_at).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});const typeLabels={confirmation:'Confirmation',shipped:'Shipped',tracking:'Tracking',refund:'Refund',comment:'Comment',return_label:'Return Label',unknown:'Unknown'};const statusCls=e.status==='sent'?'status-sent':e.status==='failed'?'status-failed':'status-skipped';tr.innerHTML=`<td>${dt}</td><td><span class="email-type-badge email-type-${e.email_type}">${typeLabels[e.email_type]||e.email_type}</span></td><td>${escHtml(e.recipient)}</td><td>${escHtml(e.subject)}</td><td>${e.invoice_number?'<strong>'+escHtml(e.invoice_number)+'</strong>':'-'}</td><td><span class="status-badge ${statusCls}">${e.status.charAt(0).toUpperCase()+e.status.slice(1)}</span>${e.error?'<div style="font-size:11px;color:#e53e3e;margin-top:2px">'+escHtml(e.error)+'</div>':''}</td>`;bd.appendChild(tr)})}catch(e){ld.innerHTML=`<div class="error-text">Failed to load emails: ${e.message}</div>`}}
function formatStatus(s){return{new:'New',label_created:'Label Created',shipped:'Shipped',completed:'Completed',cancelled:'Cancelled',refunded:'Refunded'}[s]||s}
function escHtml(s){if(!s)return'';const d=document.createElement('div');d.textContent=s;return d.innerHTML}
function parseReviewProductWeight(weight){const parsed=Number.parseFloat(weight);return Number.isFinite(parsed)&&parsed>0?parsed:100}
function parseReviewProductDimension(value){const parsed=Number.parseFloat(value);return Number.isFinite(parsed)&&parsed>0?parsed:null}
function parseReviewProductQuantity(value){const parsed=Number.parseInt(value,10);return Number.isFinite(parsed)&&parsed>0?parsed:1}
function findReviewProductById(productId){return reviewOrderProducts.find((product)=>String(product.product_id||'')===String(productId||''))}
function getReviewProductDimensions(product){if(!product)return null;const length=parseReviewProductDimension(product.length_cm??product.length??product.parcel_length_cm);const width=parseReviewProductDimension(product.width_cm??product.width??product.parcel_width_cm);const height=parseReviewProductDimension(product.height_cm??product.height??product.parcel_height_cm);if(length&&width&&height)return{length,width,height};return null}
function getReviewProductOptionsHtml(selectedProductId){if(!reviewOrderProducts.length)return'<option value="">No active products available</option>';let html='<option value="">Select product</option>';reviewOrderProducts.forEach((product)=>{const productId=String(product.product_id||'');const selected=productId===selectedProductId?' selected':'';const weight=Math.round(parseReviewProductWeight(product.weight));html+=`<option value="${escHtml(productId)}"${selected}>${escHtml(product.product_name||productId)} (${weight}g)</option>`});return html}
function renderDistributorOrderDetails(order) {
    const id = order.id;
    const canQuote = ['new','label_created','shipped','completed'].includes(order.status) && !order.reship_pending;
    return `<div class="detail-section">
        <h3>Distributor Stock Order</h3>
        ${canQuote ? `<label for="distributor-label-weight-${id}">Packed parcel weight (g)</label>
        <input id="distributor-label-weight-${id}" type="number" min="1" max="1000000" step="1" required value="${Number(order.parcel_weight_g)}"
            oninput="document.getElementById('rates-container').replaceChildren()">`
        : `<p>Packed parcel weight ${Number(order.parcel_weight_g)} g</p>`}
        <h3>Order Documents</h3>
        <div id="distributor-documents-${id}">Loading documents…</div>
        <label>Signed FPVGate Reseller Agreement (PDF)
            <input type="file" accept="application/pdf,.pdf" onchange="uploadDistributorDocument(${id},'agreement',this)">
        </label>
        <label>Invoice (PDF)
            <input type="file" accept="application/pdf,.pdf" onchange="uploadDistributorDocument(${id},'invoice',this)">
        </label>
        <div id="distributor-document-status-${id}" role="status"></div>
    </div>`;
}

const distributorDocumentLabels = { agreement: 'Signed FPVGate Reseller Agreement', invoice: 'Invoice' };

async function loadDistributorDocuments(id) {
    const container = document.getElementById(`distributor-documents-${id}`);
    if(!container)return;
    try{
        const result = await storeApi(`/api/orders/${id}/documents`);
        if(result.error)throw new Error(result.error);
        container.replaceChildren();
        if(!result.documents.length)container.textContent='No documents attached.';
        result.documents.forEach(documentInfo=>{
            const row = document.createElement('div');
            row.className='detail-row';
            const label = document.createElement('span');
            label.textContent=distributorDocumentLabels[documentInfo.kind];
            const button = document.createElement('button');
            button.className='btn btn-sm btn-secondary';
            button.textContent=documentInfo.name;
            button.addEventListener('click',()=>downloadDistributorDocument(id,documentInfo));
            row.append(label,button);
            container.append(row);
        });
    }catch(error){
        container.textContent=error.message;
    }
}

async function uploadDistributorDocument(id, kind, input) {
    const file = input.files[0];
    if(!file || exampleReadOnly())return;
    const status = document.getElementById(`distributor-document-status-${id}`);
    input.disabled=true;
    status.textContent='Uploading PDF…';
    try{
        if(file.size>10*1024*1024)throw new Error('PDFs must be 10 MB or smaller.');
        const response = await fetch(`${STORE_API}/api/orders/${id}/documents/${kind}?name=${encodeURIComponent(file.name)}`,{
            method:'POST',
            headers:{Authorization:`Bearer ${adminToken}`,'Content-Type':'application/pdf'},
            body:file
        });
        if(!response.ok)throw new Error((await response.json()).error || 'Upload failed.');
        status.textContent='PDF attached.';
        await loadDistributorDocuments(id);
    }catch(error){
        status.textContent=error.message;
    }finally{
        input.disabled=false;
        input.value='';
    }
}

async function downloadDistributorDocument(id, documentInfo) {
    const status = document.getElementById(`distributor-document-status-${id}`);
    try{
        const response = await fetch(`${STORE_API}/api/orders/${id}/documents/${documentInfo.kind}/${documentInfo.id}`,{
            headers:{Authorization:`Bearer ${adminToken}`}
        });
        if(!response.ok)throw new Error('Document download failed.');
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement('a');
        link.href=url;
        link.download=documentInfo.name;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(error){
        status.textContent=error.message;
    }
}

function readOrderPence(value) {
    return /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value)<=1000000 ? Math.round(Number(value)*100) : null;
}
function getSelectedReviewProducts() {
    return reviewOrderSelections.filter(row=>row.productId).map(row=>({
        id:row.productId,
        quantity:parseReviewProductQuantity(row.quantity),
        ...(distributorOrderRequestId ? { unitPricePence:readOrderPence(row.unitPrice || '') } : {})
    }));
}
function updateReviewProductSummary(){const summary=document.getElementById('review-product-summary');if(!summary)return;const selected=getSelectedReviewProducts();if(!selected.length){summary.textContent='No products selected';return}let totalUnits=0;let totalWeight=0;selected.forEach((row)=>{const product=findReviewProductById(row.id);const quantity=parseReviewProductQuantity(row.quantity);totalUnits+=quantity;totalWeight+=parseReviewProductWeight(product?.weight)*quantity});const totalKg=(totalWeight/1000).toFixed(2);summary.textContent=`${selected.length} product type(s), ${totalUnits} unit(s), estimated weight ${Math.round(totalWeight)}g (${totalKg}kg)`}
function renderReviewProductRows(){const container=document.getElementById('review-product-rows');if(!container)return;if(!reviewOrderSelections.length)reviewOrderSelections=[{productId:'',quantity:1}];container.innerHTML=reviewOrderSelections.map((row,index)=>{const selectedId=String(row.productId||'');const quantity=parseReviewProductQuantity(row.quantity);const product=findReviewProductById(selectedId);const weight=parseReviewProductWeight(product?.weight);const lineWeight=Math.round(weight*quantity);const dimensions=getReviewProductDimensions(product);const dimensionsText=dimensions?` ${dimensions.length}x${dimensions.width}x${dimensions.height}cm`:'';const stockText=product&&Number.isFinite(Number(product.stock_quantity))?` • Stock ${product.stock_quantity}`:'';const meta=product?`${weight}g each • line ${lineWeight}g${dimensionsText}${stockText}`:'Choose a product and quantity';const disableRemove=reviewOrderSelections.length===1?' disabled':'';return`<div class="review-product-row"><select onchange="updateReviewProductSelection(${index},'productId',this.value)">${getReviewProductOptionsHtml(selectedId)}</select><input type="number" aria-label="Quantity" min="1" value="${quantity}" onchange="updateReviewProductSelection(${index},'quantity',this.value)" inputmode="numeric"><button type="button" class="review-product-remove" onclick="removeReviewProductRow(${index})"${disableRemove} title="Remove row">&times;</button><div class="review-product-meta">${escHtml(meta)}</div>${distributorOrderRequestId ? `<label class="review-product-meta">Wholesale unit price (&pound;)<input type="number" min="0" max="1000000" step="0.01" oninput="reviewOrderSelections[${index}].unitPrice=this.value"></label>` : ''}</div>`}).join('');
    if(distributorOrderRequestId){
        container.querySelectorAll('label input').forEach((input,index)=>{input.value=reviewOrderSelections[index].unitPrice || ''});
    }
    updateReviewProductSummary()
}
function addReviewProductRow(){reviewOrderSelections.push({productId:'',quantity:1});renderReviewProductRows()}
function removeReviewProductRow(index){if(index<0||index>=reviewOrderSelections.length)return;if(reviewOrderSelections.length===1){reviewOrderSelections=[{productId:'',quantity:1}]}else{reviewOrderSelections.splice(index,1)}renderReviewProductRows()}
function updateReviewProductSelection(index,field,value){if(index<0||index>=reviewOrderSelections.length)return;if(field==='quantity'){reviewOrderSelections[index].quantity=parseReviewProductQuantity(value)}else{reviewOrderSelections[index].productId=String(value||'')}renderReviewProductRows()}
async function ensureReviewOrderProductsLoaded(){const response=await storeApi('/api/inventory');const products=Array.isArray(response.products)?response.products:[];reviewOrderProducts=products.filter((product)=>product&&product.active!==0&&product.active!==false)}
async function openTestOrderModal(distributor = false) {
    if(exampleReadOnly())return;
    distributorOrderRequestId = distributor ? crypto.randomUUID() : null;
    const modal = document.getElementById('test-order-modal');
    modal.querySelectorAll('input, textarea').forEach(input=>{input.value=input.defaultValue});
    document.getElementById('manual-order-title').textContent = distributor ? 'Create Distributor Stock Order' : 'Create Review Order (\u00a30)';
    document.getElementById('manual-order-help').textContent = distributor
        ? 'Record the order for sales analytics. Attach the signed agreement and invoices from the saved order.'
        : 'Record a review-unit shipment and purchase its label from the saved order.';
    document.getElementById('manual-order-company').textContent = distributor ? 'Distributor company' : 'Company (optional)';
    document.getElementById('manual-order-product-help').textContent = distributor
        ? 'Use the agreed wholesale price in GBP for each product.'
        : 'Parcel weight and size are estimated from the selected products.';
    document.getElementById('distributor-order-fields').hidden = !distributor;
    document.getElementById('review-order-fields').hidden = distributor;
    document.getElementById('test-order-error').textContent='';
    const submit = document.getElementById('test-order-submit');
    submit.textContent = distributor ? 'Create Distributor Stock Order' : 'Create Review Order';
    modal.classList.add('open');
    document.body.classList.add('no-scroll');
    reviewOrderProducts=[];
    reviewOrderSelections=[{productId:'',quantity:1}];
    renderReviewProductRows();
    try{
        await ensureReviewOrderProductsLoaded();
        renderReviewProductRows();
    }catch(e){
        document.getElementById('test-order-error').textContent='Failed to load products: '+e.message;
    }
}
function closeTestOrderModal(){
    if(document.getElementById('test-order-submit').disabled)return;
    document.getElementById('test-order-modal').classList.remove('open');
    document.body.classList.remove('no-scroll');
}
async function submitTestOrder(){
if(exampleReadOnly())return;
const err=document.getElementById('test-order-error');
const btn=document.getElementById('test-order-submit');
err.textContent='';
const name=document.getElementById('test-customer-name').value.trim();
const email=document.getElementById('test-customer-email').value.trim();
const company=document.getElementById('test-company').value.trim();
const phone=document.getElementById('test-phone').value.trim();
const address1=document.getElementById('test-address1').value.trim();
const address2=document.getElementById('test-address2').value.trim();
const city=document.getElementById('test-city').value.trim();
const province=document.getElementById('test-province').value.trim();
const postalCode=document.getElementById('test-postcode').value.trim();
const country=(document.getElementById('test-country').value.trim()||'GB').toUpperCase();
const selectedProducts=getSelectedReviewProducts();
const shippingMethod=document.getElementById('test-shipping-method').value.trim()||'Review Unit Shipment';
const notes=document.getElementById('test-order-notes').value.trim();
const discountCode=(document.getElementById('test-discount-code')?.value||'').trim().toUpperCase();
const labelsInput=(document.getElementById('test-order-labels').value||'').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);
const labels=[...new Set(labelsInput)];
const distributor = distributorOrderRequestId !== null;
const parcelWeight = document.getElementById('distributor-parcel-weight').valueAsNumber;
const shippingPence = readOrderPence(document.getElementById('distributor-shipping').value);
if(!name||!email||!address1||!city||!postalCode){err.textContent='Name, email, address line 1, city, and postcode are required';return}
if(!email.includes('@')){err.textContent='Please enter a valid email address';return}
if(country.length!==2){err.textContent='Country code must be a 2-letter code (for example, GB or US)';return}
if(!selectedProducts.length){err.textContent='Select at least one shipment product';return}
if(distributor && (!company || (country==='US' && !province))){
    err.textContent='Enter the distributor company and state for US addresses';
    return;
}
if(distributor && (!Number.isInteger(parcelWeight) || parcelWeight<1 || parcelWeight>1000000 ||
    shippingPence===null || selectedProducts.some(product=>product.unitPricePence===null))){
    err.textContent='Enter a packed weight in whole grams, each unit price and the shipping charge';
    return;
}
btn.disabled=true;
btn.textContent='Creating...';
try{
const r=await storeApi(distributor?'/api/orders/distributor':'/api/orders/test','POST',{
orderType:'review',
zeroValue:true,
customerName:name,
customerEmail:email,
shippingAddress:{
name,
company,
address1,
address2,
city,
province,
postalCode,
country,
phone,
email
},
selectedProducts,
shippingFees:0,
total:0,
shippingMethod:distributor?'Distributor Shipment':shippingMethod,
labels:labels.length?labels:['review'],
notes,
...(discountCode ? { discountCode } : {}),
...(distributor ? { requestId:distributorOrderRequestId, parcelWeight, shippingPence } : {})
});
if(r.error)throw new Error(r.error);
btn.disabled=false;
closeTestOrderModal();
if(document.getElementById('section-orders').classList.contains('active'))loadOrders();else{switchSection('orders',document.querySelectorAll('.nav-item')[1])}
if(distributor)openDetail(r.order.id);
}catch(e){err.textContent='Failed: '+e.message}
btn.disabled=false;
btn.textContent=distributor?'Create Distributor Stock Order':'Create Review Order'
}
function countryFlag(c){if(!c||c.length!==2)return'';const cp=[...c.toUpperCase()].map(x=>0x1F1E6-65+x.charCodeAt(0));return String.fromCodePoint(...cp)}

// --- User Management ---
async function loadUsers(){const ld=document.getElementById('users-loading'),tb=document.getElementById('users-table'),em=document.getElementById('users-empty');ld.style.display='block';tb.style.display='none';em.style.display='none';try{const d=await storeApi('/api/users');const owners=d.owner_emails||[];const ol=document.getElementById('owner-users-list');ol.innerHTML=owners.length===0?'<div style="color:#a0aec0;font-size:13px">No owner emails configured</div>':owners.map(e=>'<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #f7fafc"><span style="font-size:14px">'+escHtml(e)+'</span><span class="status-badge status-shipped" style="font-size:10px">OWNER</span></div>').join('');const users=d.users||[];ld.style.display='none';if(users.length===0){em.style.display='block';return}tb.style.display='table';const bd=document.getElementById('users-body');bd.innerHTML='';users.forEach(u=>{const tr=document.createElement('tr');const dt=new Date(u.added_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});tr.innerHTML='<td><strong>'+escHtml(u.email)+'</strong></td><td>'+escHtml(u.name||'-')+'</td><td>'+dt+'</td><td><button class="btn btn-sm btn-danger" onclick="removeUser(\''+escHtml(u.email)+'\')" >Remove</button></td>';bd.appendChild(tr)})}catch(e){ld.innerHTML='<div class="error-text">Failed to load users: '+e.message+'</div>'}}
async function addUser(){if(exampleReadOnly())return;const emailEl=document.getElementById('add-user-email');const nameEl=document.getElementById('add-user-name');const err=document.getElementById('add-user-error');err.textContent='';const email=emailEl.value.trim();const name=nameEl.value.trim();if(!email){err.textContent='Email is required';return}try{const r=await storeApi('/api/users','POST',{email,name});if(r.error){err.textContent=r.error;return}emailEl.value='';nameEl.value='';loadUsers()}catch(e){err.textContent='Failed: '+e.message}}
async function removeUser(email){if(exampleReadOnly())return;if(!confirm('Remove access for '+email+'?'))return;try{const r=await storeApi('/api/users/'+encodeURIComponent(email),'DELETE');if(r.error){alert(r.error);return}loadUsers()}catch(e){alert('Failed: '+e.message)}}

// --- Analytics ---
let analyticsCharts={};let analyticsDateRange=30;let analyticsForecastDays=30;let analyticsData=null;
function setAnalyticsDateFilter(days,btn){analyticsDateRange=days;document.querySelectorAll('#section-analytics .controls .filter-btn').forEach(b=>b.classList.remove('active'));btn.classList.add('active');loadAnalytics()}
function setForecastPeriod(days,btn){analyticsForecastDays=days;document.querySelectorAll('.analytics-forecast-controls .filter-btn').forEach(b=>b.classList.remove('active'));btn.classList.add('active');if(analyticsData)renderForecastChart(analyticsData.time_series)}
async function loadAnalytics(){const ld=document.getElementById('analytics-loading'),ct=document.getElementById('analytics-content');ld.style.display='block';ct.style.display='none';try{const d=await storeApi('/api/analytics?days='+analyticsDateRange);analyticsData=d;renderAnalytics(d);ld.style.display='none';ct.style.display='block'}catch(e){ld.innerHTML='<div class="error-text">Failed to load analytics: '+e.message+'</div>'}}
function renderAnalytics(d){const s=d.summary;document.getElementById('an-total-revenue').innerHTML='£'+s.total_revenue.toFixed(2);document.getElementById('an-net-revenue').innerHTML='£'+s.net_revenue.toFixed(2);document.getElementById('an-refunds-sub').textContent=s.total_refunds>0?'Refunds: -£'+s.total_refunds.toFixed(2):'';document.getElementById('an-total-cost').innerHTML='£'+s.manufacture_cost.toFixed(2);document.getElementById('an-shipping-cost').innerHTML='£'+s.shipping_cost.toFixed(2);document.getElementById('an-gross-profit').innerHTML='<span class="'+(s.gross_profit>=0?'profit-positive':'profit-negative')+'">£'+s.gross_profit.toFixed(2)+'</span>';document.getElementById('an-gross-margin').innerHTML='<span class="margin-badge '+(s.gross_margin>=50?'margin-good':s.gross_margin>=20?'margin-ok':'margin-bad')+'">'+s.gross_margin.toFixed(1)+'%</span>';document.getElementById('an-avg-order').innerHTML='£'+s.avg_order_value.toFixed(2);document.getElementById('an-total-orders-sub').textContent=s.total_orders+' order'+(s.total_orders!==1?'s':'');renderRevenueChart(d.time_series);renderForecastChart(d.time_series);renderProductTable(d.products);renderCountryTable(d.countries)}
function renderRevenueChart(data){const ctx=document.getElementById('an-revenue-chart');if(analyticsCharts.revenue)analyticsCharts.revenue.destroy();analyticsCharts.revenue=new Chart(ctx,{type:'line',data:{labels:data.map(d=>d.date),datasets:[{label:'Revenue',data:data.map(d=>d.revenue),borderColor:'#4299e1',backgroundColor:'rgba(66,153,225,0.1)',fill:true,tension:0.3,pointRadius:3,borderWidth:2,yAxisID:'y'},{label:'Profit',data:data.map(d=>d.profit),borderColor:'#48bb78',backgroundColor:'rgba(72,187,120,0.1)',fill:true,tension:0.3,pointRadius:3,borderWidth:2,yAxisID:'y'},{label:'Mfg Cost',data:data.map(d=>d.manufacture_cost),borderColor:'#ed8936',backgroundColor:'rgba(237,137,54,0.05)',fill:false,tension:0.3,pointRadius:2,borderWidth:1.5,borderDash:[5,3],yAxisID:'y'},{label:'Ship Cost',data:data.map(d=>d.shipping_cost),borderColor:'#f56565',backgroundColor:'rgba(245,101,101,0.05)',fill:false,tension:0.3,pointRadius:2,borderWidth:1.5,borderDash:[5,3],yAxisID:'y'}]},options:{responsive:true,interaction:{mode:'index',intersect:false},plugins:{tooltip:{callbacks:{label:function(ctx){return ctx.dataset.label+': £'+ctx.parsed.y.toFixed(2)}}}},scales:{y:{beginAtZero:true,grid:{color:'#e2e8f0'},ticks:{callback:v=>'£'+v}},x:{grid:{display:false}}}}})}
function renderForecastChart(data){const ctx=document.getElementById('an-forecast-chart');if(analyticsCharts.forecast)analyticsCharts.forecast.destroy();if(data.length<2){document.getElementById('an-forecast-summary').textContent='Not enough data to forecast.';analyticsCharts.forecast=new Chart(ctx,{type:'line',data:{labels:[],datasets:[]},options:{responsive:true}});return}const revenues=data.map(d=>d.revenue);const n=revenues.length;let sumX=0,sumY=0,sumXY=0,sumXX=0;for(let i=0;i<n;i++){sumX+=i;sumY+=revenues[i];sumXY+=i*revenues[i];sumXX+=i*i}const slope=(n*sumXY-sumX*sumY)/(n*sumXX-sumX*sumX);const intercept=(sumY-slope*sumX)/n;const forecastDays=analyticsForecastDays;const historicalLabels=data.map(d=>d.date);const historicalRevenue=revenues;const forecastLabels=[];const forecastRevenue=[];const lastDate=new Date(data[data.length-1].date);for(let i=1;i<=forecastDays;i++){const d=new Date(lastDate);d.setDate(d.getDate()+i);forecastLabels.push(d.toISOString().split('T')[0]);const predicted=Math.max(0,intercept+slope*(n-1+i));forecastRevenue.push(Math.round(predicted*100)/100)}const allLabels=[...historicalLabels,...forecastLabels];const histData=historicalRevenue.map(v=>v);const foreData=new Array(historicalRevenue.length).fill(null);foreData[foreData.length-1]=historicalRevenue[historicalRevenue.length-1];foreData.push(...forecastRevenue);analyticsCharts.forecast=new Chart(ctx,{type:'line',data:{labels:allLabels,datasets:[{label:'Actual Revenue',data:histData.concat(new Array(forecastDays).fill(null)),borderColor:'#4299e1',backgroundColor:'rgba(66,153,225,0.1)',fill:true,tension:0.3,pointRadius:2,borderWidth:2},{label:'Forecast',data:foreData,borderColor:'#9f7aea',backgroundColor:'rgba(159,122,234,0.1)',fill:true,tension:0.3,pointRadius:2,borderWidth:2,borderDash:[6,3]}]},options:{responsive:true,interaction:{mode:'index',intersect:false},plugins:{tooltip:{callbacks:{label:function(ctx){if(ctx.parsed.y===null)return null;return ctx.dataset.label+': £'+ctx.parsed.y.toFixed(2)}}}},scales:{y:{beginAtZero:true,grid:{color:'#e2e8f0'},ticks:{callback:v=>'£'+v}},x:{grid:{display:false}}}}});const projectedTotal=forecastRevenue.reduce((s,v)=>s+v,0);const dailyAvg=projectedTotal/forecastDays;const summary=document.getElementById('an-forecast-summary');summary.innerHTML='Projected revenue over next '+forecastDays+' days: <strong>£'+projectedTotal.toFixed(2)+'</strong> (avg £'+dailyAvg.toFixed(2)+'/day). Trend: <strong>'+(slope>=0?'↑ Growing':'↓ Declining')+'</strong> at £'+Math.abs(slope).toFixed(2)+'/day.'}
function renderProductTable(products){const tb=document.getElementById('an-product-body');const em=document.getElementById('an-product-empty');const tbl=document.getElementById('an-product-table');if(products.length===0){tbl.style.display='none';em.style.display='block';return}tbl.style.display='table';em.style.display='none';tb.innerHTML='';products.forEach(p=>{const tr=document.createElement('tr');const profitCls=p.profit>=0?'profit-positive':'profit-negative';const marginCls=p.margin>=50?'margin-good':p.margin>=20?'margin-ok':'margin-bad';tr.innerHTML='<td><strong>'+escHtml(p.name)+'</strong></td><td>'+p.units_sold+'</td><td>£'+p.revenue.toFixed(2)+'</td><td>£'+p.total_cost.toFixed(2)+'</td><td class="'+profitCls+'">£'+p.profit.toFixed(2)+'</td><td><span class="margin-badge '+marginCls+'">'+p.margin.toFixed(1)+'%</span></td>';tb.appendChild(tr)})}
function renderCountryTable(countries){const ct=document.getElementById('an-country-table');const em=document.getElementById('an-country-empty');if(countries.length===0){ct.innerHTML='';em.style.display='block';return}em.style.display='none';ct.innerHTML=countries.map(c=>'<div class="country-row-analytics"><div class="country-info"><span style="font-size:20px">'+countryFlag(c.country)+'</span><span><strong>'+escHtml(c.country)+'</strong></span></div><div class="country-stats"><span>'+c.orders+' order'+(c.orders!==1?'s':'')+'</span><span>£'+c.revenue.toFixed(2)+'</span></div></div>').join('')}

// --- QR Code Tools ---
function generateQR(){
    const url=document.getElementById('qr-url').value.trim();
    const size=parseInt(document.getElementById('qr-size').value);
    if(!url){alert('Enter a URL');return}
    const qr=qrcode(0,'M');
    qr.addData(url);
    qr.make();
    const canvas=document.getElementById('qr-canvas');
    const count=qr.getModuleCount();
    const cellSize=Math.floor(size/count);
    const realSize=cellSize*count;
    canvas.width=realSize;
    canvas.height=realSize;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#ffffff';
    ctx.fillRect(0,0,realSize,realSize);
    ctx.fillStyle='#000000';
    for(let r=0;r<count;r++)for(let c=0;c<count;c++)if(qr.isDark(r,c))ctx.fillRect(c*cellSize,r*cellSize,cellSize,cellSize);
    document.getElementById('qr-output').style.display='block';
    document.getElementById('qr-url-label').textContent=url;
}
function downloadQR(format){
    const url=document.getElementById('qr-url').value.trim();
    const size=parseInt(document.getElementById('qr-size').value);
    if(!url)return;
    if(format==='png'){
        const canvas=document.getElementById('qr-canvas');
        const link=document.createElement('a');
        link.download='fpvgate-quickstart-qr.png';
        link.href=canvas.toDataURL('image/png');
        link.click();
    } else if(format==='svg'){
        const qr=qrcode(0,'M');
        qr.addData(url);
        qr.make();
        const svgStr=qr.createSvgTag({cellSize:Math.floor(size/qr.getModuleCount()),margin:0});
        const blob=new Blob([svgStr],{type:'image/svg+xml'});
        const link=document.createElement('a');
        link.download='fpvgate-quickstart-qr.svg';
        link.href=URL.createObjectURL(blob);
        link.click();
        URL.revokeObjectURL(link.href);
    }
}

// --- URL Shortener ---
function generateRandomSlug(){
    const chars='abcdefghijkmnpqrstuvwxyz23456789';
    let s='';
    for(let i=0;i<6;i++)s+=chars[Math.floor(Math.random()*chars.length)];
    return s;
}
async function createShortUrl(){if(exampleReadOnly())return;
    const dest=document.getElementById('short-url-dest').value.trim();
    const slugInput=document.getElementById('short-url-slug').value.trim();
    const err=document.getElementById('short-url-error');
    const result=document.getElementById('short-url-result');
    err.textContent='';result.style.display='none';
    if(!dest){err.textContent='Enter a destination URL';return}
    try{new URL(dest)}catch(e){err.textContent='Enter a valid URL';return}
    const slug=slugInput||generateRandomSlug();
    try{
        const r=await storeApi('/api/urls','POST',{slug,url:dest});
        if(r.error){err.textContent=r.error;return}
        const shortUrl='https://fpvgate.xyz/'+r.slug;
        document.getElementById('short-url-value').textContent=shortUrl;
        result.style.display='block';
        document.getElementById('short-url-dest').value='';
        document.getElementById('short-url-slug').value='';
        loadShortUrls();
    }catch(e){err.textContent='Failed: '+e.message}
}
function copyShortUrl(){
    const url=document.getElementById('short-url-value').textContent;
    const btn=document.getElementById('short-url-copy-btn');
    navigator.clipboard.writeText(url).then(()=>{
        btn.textContent='Copied!';
        setTimeout(()=>btn.textContent='Copy',2000);
    }).catch(()=>{
        const ta=document.createElement('textarea');
        ta.value=url;document.body.appendChild(ta);ta.select();
        document.execCommand('copy');document.body.removeChild(ta);
        btn.textContent='Copied!';
        setTimeout(()=>btn.textContent='Copy',2000);
    });
}
async function loadShortUrls(){
    const ld=document.getElementById('short-urls-loading'),tb=document.getElementById('short-urls-table'),em=document.getElementById('short-urls-empty');
    ld.style.display='block';tb.style.display='none';em.style.display='none';
    try{
        const d=await storeApi('/api/urls');
        const urls=d.urls||[];
        ld.style.display='none';
        if(urls.length===0){em.style.display='block';return}
        tb.style.display='table';
        const bd=document.getElementById('short-urls-body');
        bd.innerHTML='';
        urls.forEach(u=>{
            const tr=document.createElement('tr');
            const short='fpvgate.xyz/'+escHtml(u.slug);
            const dt=u.created_at?new Date(u.created_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'-';
            tr.innerHTML=`<td><strong>${short}</strong></td><td style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><a href="${escHtml(u.url)}" target="_blank" style="color:#4299e1;text-decoration:none">${escHtml(u.url)}</a></td><td>${u.clicks||0}</td><td>${dt}</td><td><button class="btn btn-sm btn-secondary" onclick="copyUrlValue('https://${short}')">Copy</button> <button class="btn btn-sm btn-danger" onclick="deleteShortUrl('${escHtml(u.slug)}')">Delete</button></td>`;
            bd.appendChild(tr);
        });
    }catch(e){ld.innerHTML=`<div class="error-text">Failed to load: ${e.message}</div>`}
}
function copyUrlValue(url){
    navigator.clipboard.writeText(url).then(()=>{
        const btn=event.target;btn.textContent='Copied!';
        setTimeout(()=>btn.textContent='Copy',2000);
    }).catch(()=>{
        const ta=document.createElement('textarea');
        ta.value=url;document.body.appendChild(ta);ta.select();
        document.execCommand('copy');document.body.removeChild(ta);
        const btn=event.target;btn.textContent='Copied!';
        setTimeout(()=>btn.textContent='Copy',2000);
    });
}
async function deleteShortUrl(slug){if(exampleReadOnly())return;
    if(!confirm('Delete short URL fpvgate.xyz/'+slug+'?'))return;
    try{
        const r=await storeApi('/api/urls/'+encodeURIComponent(slug),'DELETE');
        if(r.error){alert(r.error);return}
        loadShortUrls();
    }catch(e){alert('Failed: '+e.message)}
}

// --- Printable Invoice (4x6" label) ---
async function printInvoice(id){
    try{
        const o=await storeApi(`/api/orders/${id}`);
        const a=o.shipping_address||{};
        const items=Array.isArray(o.items)?o.items:[];
        const dt=new Date(o.created_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
        const invNum=o.invoice_number||o.id;

        const isC5MKAIO=items.some(item=>item.id==='FPVGate C5MK AIO'||/^FPVGate C5MK AIO(?:$| - )/i.test(item.name||''));
        const guideUrl=isC5MKAIO?'https://fpvgate.xyz/c5mk-quickstart.html':'https://fpvgate.xyz/quickstart.html';
        const qr=qrcode(0,'M');
        qr.addData(guideUrl);
        qr.make();
        const qrCvs=document.createElement('canvas');
        const mc=qr.getModuleCount();
        const cs=3;
        const quiet=4;
        qrCvs.width=(mc+quiet*2)*cs;qrCvs.height=(mc+quiet*2)*cs;
        const qx=qrCvs.getContext('2d');
        qx.fillStyle='#fff';qx.fillRect(0,0,qrCvs.width,qrCvs.height);
        qx.fillStyle='#000';
        for(let r=0;r<mc;r++)for(let c=0;c<mc;c++)if(qr.isDark(r,c))qx.fillRect((c+quiet)*cs,(r+quiet)*cs,cs,cs);
        const qrUrl=qrCvs.toDataURL('image/png');

        const esc=s=>{if(!s)return'';const d=document.createElement('div');d.textContent=s;return d.innerHTML};
        const addr=[a.name||o.customer_name,a.company,a.address1,a.address2,[a.city,a.province].filter(Boolean).join(', '),a.postalCode,a.country].filter(Boolean).map(l=>esc(l)).join('<br>');
        const itemRows=items.map(i=>`<tr><td>${esc(i.name)}${i.preorderQuantity?` (PRE-ORDER x${i.preorderQuantity})`:''}</td><td style="text-align:center">${i.quantity}</td><td style="text-align:right">&pound;${parseFloat(i.totalPrice||i.price*i.quantity).toFixed(2)}</td></tr>`).join('');

        const w=window.open('','_blank');
        w.document.write(`<!DOCTYPE html><html><head><title>Invoice #${invNum}</title>
<style>
@page{size:4in 6in;margin:0}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#000;width:4in;padding:0;margin:0;font-size:9px;line-height:1.35;font-weight:600;-webkit-print-color-adjust:exact}
.hdr{display:flex;justify-content:space-between;align-items:center;padding-bottom:6px;border-bottom:1.5px solid #000;margin-bottom:6px}
.hdr img{height:28px}
.hdr-r{text-align:right}
.hdr-r h1{font-size:13px;font-weight:800;letter-spacing:0.5px}
.hdr-r p{font-size:8px;color:#444}
.grid{display:flex;gap:12px;margin-bottom:6px}
.grid .col{flex:1}
.grid h3{font-size:7px;text-transform:uppercase;letter-spacing:0.8px;color:#444;margin-bottom:2px;font-weight:800}
.grid p{font-size:9px;line-height:1.4}
.trk{background:#f0f0f0;border:1px solid #ccc;border-radius:3px;padding:3px 6px;margin-top:3px;font-size:8px;font-weight:600}
.trk strong{color:#000}
table{width:100%;border-collapse:collapse;margin-bottom:4px}
table thead th{padding:3px 4px;text-align:left;font-size:7px;text-transform:uppercase;letter-spacing:0.3px;color:#444;font-weight:800;border-bottom:1.5px solid #000}
table thead th:nth-child(2){text-align:center}
table thead th:last-child{text-align:right}
table td{padding:3px 4px;font-size:9px;font-weight:600;border-bottom:0.5px solid #ddd}
.tots{display:flex;justify-content:flex-end;margin-bottom:6px}
.tots-inner{width:140px}
.tots .r{display:flex;justify-content:space-between;font-size:9px;padding:1px 0;font-weight:600}
.tots .r.t{border-top:1.5px solid #000;margin-top:2px;padding-top:3px;font-weight:800;font-size:10px}
.qs{border:1.5px solid #000;border-radius:4px;padding:8px;margin-bottom:6px}
.qs h2{font-size:10px;font-weight:800;margin-bottom:5px;display:flex;align-items:center;gap:4px}
.qs-inner{display:flex;gap:8px;align-items:flex-start}
.qs-inner img{width:68px;height:68px;flex-shrink:0}
.qs-inner ol{margin:0;padding-left:12px}
.qs-inner li{margin-bottom:2px;font-size:8px;line-height:1.3;font-weight:600}
.qs-inner li strong{color:#000}
.cred{display:inline-flex;gap:8px;background:#f0f0f0;border:1px solid #ccc;border-radius:2px;padding:2px 6px;margin-top:2px;font-size:7.5px}
.cred span{font-weight:800}
.qs-link{margin-top:3px;font-size:7px;color:#666}
.ftr{text-align:center;font-size:7px;color:#666;padding-top:4px;border-top:0.5px solid #ccc}
.page{width:4in;height:6in;padding:10px 14px;overflow:hidden;page-break-after:always}
.label-page{width:4in;height:6in;padding:0;margin:0;page-break-before:always;overflow:hidden}
.label-page iframe{width:100%;height:100%;border:none}
@media print{.no-print{display:none!important}}
</style></head><body>
<div style="text-align:right;margin-bottom:6px" class="no-print"><button onclick="window.print()" style="padding:6px 16px;background:#000;color:#fff;border:none;border-radius:4px;font-size:12px;cursor:pointer">Print</button></div>
<div class="page">
<div class="hdr">
<img src="https://fpvgate.xyz/logo-black.png" alt="FPVGate">
<div class="hdr-r"><h1>PACKING SLIP</h1><p>#${esc(String(invNum))} | ${dt}</p></div>
</div>
<div class="grid">
<div class="col"><h3>Ship To</h3><p>${addr}</p></div>
<div class="col"><h3>Order Details</h3><p>#${esc(String(invNum))}<br>${esc(o.shipping_method||'Standard Shipping')}</p>${o.tracking_number?'<div class="trk"><strong>Tracking:</strong> '+esc(o.tracking_number)+'</div>':''}</div>
</div>
<table><thead><tr><th>Item</th><th>Qty</th><th>Total</th></tr></thead><tbody>${itemRows}</tbody></table>
<div class="tots"><div class="tots-inner">
<div class="r"><span>Subtotal</span><span>&pound;${items.reduce((s,i)=>s+parseFloat(i.totalPrice||i.price*i.quantity),0).toFixed(2)}</span></div>
<div class="r"><span>Shipping</span><span>&pound;${parseFloat(o.shipping_fees||0).toFixed(2)}</span></div>
<div class="r t"><span>Total</span><span>&pound;${parseFloat(o.total).toFixed(2)}</span></div>
</div></div>
<div class="qs">
<h2><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M13 10V3L4 14h7v7l9-11h-7z"/></svg> Quick Start</h2>
<div class="qs-inner">
<img src="${qrUrl}" alt="QR">
<div>
<ol>${isC5MKAIO?`
<li>Power the gate through the <strong>S3 USB-C port</strong>.</li>
<li>Wi-Fi: join <strong>FPVGate_XXXX</strong> (password <strong>fpvgate1</strong>), then open <strong>http://192.168.4.1</strong>.</li>
<li>USB: use a data cable on Windows or Linux and open <strong>http://192.168.7.1</strong>.</li>
<li>Open <strong>Calibration</strong> and set your pilot channels.</li>
`:`
<li>Insert <strong>SD card</strong>, connect <strong>USB-C</strong> power.</li>
<li>Connect to WiFi: <div class="cred"><span>SSID:</span> FPVGate <span>Pass:</span> fpvgate1</div></li>
<li>Open <strong>http://fpvgate.local</strong> or <strong>192.168.4.1</strong></li>
<li>Set pilot name, voice & LEDs in <strong>Configuration</strong>.</li>
`}</ol>
<div class="qs-link">Full guide: <a href="${guideUrl}">${guideUrl.slice(8)}</a></div>
</div>
</div>
</div>
<div class="ftr">Thank you for your order! | fpvgate.xyz</div>
</div>
${o.label_url?'<div class="label-page"><iframe src="'+esc(o.label_url)+'#toolbar=0&navpanes=0"></iframe></div>':''}
</body></html>`);
        w.document.close();
    }catch(e){alert('Failed to generate invoice: '+e.message)}
}


function addVariantRow(prefix,v={}) {
 const row=document.createElement('div');row.className='variant-row';row.style.cssText='display:flex;gap:8px;margin:8px 0';row.dataset.variantId=v.id||('v_'+crypto.randomUUID().replaceAll('-',''));
 const name=document.createElement('input');name.placeholder='e.g. DIY Kit';name.value=v.name||'';name.maxLength=100;name.className='variant-name';
 const price=document.createElement('input');price.type='number';price.min='0.01';price.step='0.01';price.placeholder='Price GBP';price.value=v.price??'';price.className='variant-price';
 const remove=document.createElement('button');remove.type='button';remove.textContent='Remove';remove.onclick=()=>row.remove();row.append(name,price,remove);document.getElementById(prefix+'-variant-rows').append(row);
}
function readReleaseFields(prefix) {
 const date=document.getElementById(prefix+'-product-release').value;
 return {publication_status:document.getElementById(prefix+'-product-publication').value,release_at:date?new Date(date).toISOString():null,variants:document.getElementById(prefix+'-product-variants-enabled').checked?[...document.querySelectorAll('#'+prefix+'-variant-rows .variant-row')].map(row=>({id:row.dataset.variantId,name:row.querySelector('.variant-name').value.trim(),price:Number(row.querySelector('.variant-price').value)})):[]};
}
function validateReleaseFields(prefix) {
 try {const data=readReleaseFields(prefix);if(data.publication_status==='scheduled'&&!data.release_at)throw new Error('Choose a release date and time');if(document.getElementById(prefix+'-product-variants-enabled').checked&&!data.variants.length)throw new Error('Add a variant or disable variants');if(data.variants.some(v=>!v.name||!Number.isFinite(v.price)||v.price<=0||Math.abs(v.price*100-Math.round(v.price*100))>0.000001))throw new Error('Each variant needs a name and positive price with up to two decimal places');return true;}catch(e){document.getElementById((prefix==='new'?'add':'edit')+'-product-error').textContent=e.message;return false;}
}
function loadReleaseFields(p) {
 document.getElementById('edit-product-publication').value=p.publication_status||'published';const date=p.release_at?new Date(p.release_at):null;document.getElementById('edit-product-release').value=date?new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16):'';
 const variants=JSON.parse(p.variants||'[]');document.getElementById('edit-product-variants-enabled').checked=variants.length>0;document.getElementById('edit-variant-fields').hidden=!variants.length;document.getElementById('edit-variant-rows').replaceChildren();variants.forEach(v=>addVariantRow('edit',v));
}
function makeNewMainImage(index){if(addingProduct||createdProductId)return;newProductImages.unshift(newProductImages.splice(index,1)[0]);renderNewProductImages()}
async function makeMainImage(index){if(exampleReadOnly())return;try{const order=currentEditImages.map((_,i)=>i);order.unshift(order.splice(index,1)[0]);const r=await storeApi('/api/inventory/'+encodeURIComponent(document.getElementById('edit-product-id').value)+'/images/reorder','POST',{order});if(r.error)throw new Error(r.error);currentEditImages=order.map(i=>currentEditImages[i]);renderEditImageGallery()}catch(e){alert(e.message)}}
function previewStore(){if(exampleReadOnly())return;window.open('../shop.html?preview=1#store-preview='+encodeURIComponent(adminToken),'_blank','noopener')}
