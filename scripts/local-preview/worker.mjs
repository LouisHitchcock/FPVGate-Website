// LOCAL ONLY: imports the real API, with isolated D1/R2 and all provider calls mocked.
import store from '../../store/worker.js';
import analytics from '../../analytics/worker.js';

const json = (data,status=200) => Response.json(data,{status,headers:{'Access-Control-Allow-Origin':'*'}});
let lastCheckout;
globalThis.fetch = async (input,options={}) => {
    const url = new URL(typeof input==='string'?input:input.url);
    if(url.hostname==='api.resend.com')return json({id:crypto.randomUUID()});
    if(url.hostname==='discord.com')return json({id:String(Date.now())+'000000'});
    if(url.hostname==='api.goshippo.com'){
        if(url.pathname.includes('/transactions'))return json({object_id:'preview-label-'+Date.now(),status:'SUCCESS',tracking_number:'LOCAL-RETURN-'+Date.now(),label_url:'http://127.0.0.1:8038/__preview/label',tracking_url_provider:'http://127.0.0.1:8038/__preview/label',label_file_type:'PDF_4x6'});
        if(url.pathname.includes('/shipments'))return json({object_id:'preview-shipment',rates:[{object_id:'preview-rate',amount:'4.50',currency:'GBP',provider:'Demo carrier',servicelevel:{name:'Tracked (simulation)'},estimated_days:3}]});
        return json({object_id:'preview-customs'});
    }
    if(url.hostname==='api.stripe.com'){
        if(url.pathname.includes('/checkout/sessions')){
            const form=new URLSearchParams(options.body);let amount=0;
            for(let i=0;form.has('line_items['+i+'][quantity]');i++)amount+=Number(form.get('line_items['+i+'][quantity]'))*Number(form.get('line_items['+i+'][price_data][unit_amount]'));
            const shipping=Number(form.get('shipping_options[0][shipping_rate_data][fixed_amount][amount]') || 0);
            lastCheckout={id:'preview_'+crypto.randomUUID(),payment_intent:'pi_preview',amount_total:amount+shipping,currency:'gbp',shipping_cost:{amount_total:shipping},customer_details:{email:form.get('customer_email') || 'buyer@example.invalid'},metadata:{order_items:form.get('metadata[order_items]'),shipping_address:form.get('metadata[shipping_address]'),preorder_items:form.get('metadata[preorder_items]')}};
            const address=JSON.parse(lastCheckout.metadata.shipping_address || '{}');lastCheckout.customer_details.email=address.email || 'buyer@example.invalid';
            return json({id:lastCheckout.id,url:'http://127.0.0.1:8038/order-success.html?session_id='+lastCheckout.id});
        }
        return json({id:'preview_refund_'+Date.now(),status:'succeeded'});
    }
    throw new Error('External provider request blocked in local review.');
};

export default {
    async fetch(request,env){
        // Never expose this wrapper beyond a loopback-only Wrangler session.
        const url=new URL(request.url);
        if(!['127.0.0.1','localhost'].includes(url.hostname))return json({error:'Local preview only'},403);
        const isAnalytics=url.pathname.startsWith('/analytics/');
        url.pathname=url.pathname.replace(/^\/(store|analytics)/,'') || '/';
        const headers=new Headers(request.headers);headers.set('CF-Connecting-IP','127.0.0.1');
        if(request.method==='OPTIONS')return new Response(null,{headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, POST, PUT, DELETE, OPTIONS'}});
        if(!isAnalytics && url.pathname==='/auth/verify')return json({email:'local-review@example.invalid',name:'Local review'});
        if(!isAnalytics && url.pathname==='/auth/google')return Response.redirect('http://127.0.0.1:8038/admin/',302);
        const forwarded=new Request(url,{method:request.method,headers,...(['GET','HEAD'].includes(request.method)?{}:{body:await request.arrayBuffer()})});
        const result=await (isAnalytics?analytics:store).fetch(forwarded,isAnalytics?{...env,DB:env.ANALYTICS_DB}:env);
        if(!isAnalytics && url.pathname==='/checkout' && result.ok && lastCheckout){
            await store.fetch(new Request('http://127.0.0.1/webhook/stripe',{method:'POST',body:JSON.stringify({type:'checkout.session.completed',created:Math.floor(Date.now()/1000),data:{object:lastCheckout}})}),env);
        }
        return result;
    }
};
