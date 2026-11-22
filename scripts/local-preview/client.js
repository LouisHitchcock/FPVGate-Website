// Injected only by the local review server, never referenced by public HTML.
(function(){
    if(!['127.0.0.1','localhost'].includes(location.hostname))return;
    window.FPVGATE_LOCAL_REVIEW=true;
    if(navigator.serial){
        try{
            navigator.serial.requestPort=async()=>{throw new DOMException('USB flashing is disabled in local review.','NotAllowedError');};
            navigator.serial.getPorts=async()=>[];
        }catch{}
    }
    try{sessionStorage.setItem('fpvgate_admin_token','local-review-only');localStorage.removeItem('fpvgate_remember');}catch{}
    const original=window.fetch.bind(window);
    window.fetch=(input,options)=>{
        const url=new URL(typeof input==='string'?input:input.url,location.href);
        const service=url.hostname==='fpvgate-store.fpvgate-analytics.workers.dev'?'store':url.hostname==='fpvgate-analytics.fpvgate-analytics.workers.dev'?'analytics':null;
        return original(service?'/__preview/'+service+url.pathname+url.search:input,options);
    };
    document.addEventListener('DOMContentLoaded',()=>{
        const banner=document.createElement('aside');banner.className='local-review-banner';banner.textContent='LOCAL REVIEW — demo data. Payments, emails, postage and Discord alerts are simulated. ';
        const home=document.createElement('a');home.href='/';home.textContent='Website';const admin=document.createElement('a');admin.href='/admin/';admin.textContent='Admin';banner.append(home,' · ',admin);document.body.prepend(banner);
        const style=document.createElement('style');style.textContent='.local-review-banner{position:sticky;top:0;z-index:10001;padding:10px 16px;background:#ffd681;color:#191714;font:13px system-ui;line-height:1.5}.local-review-banner a{color:#17385d;text-decoration:underline}.navbar{top:var(--review-banner-height,40px)!important}.mobile-header{top:var(--review-banner-height,40px)!important}.sidebar{top:var(--review-banner-height,40px)!important}';document.head.append(style);
        new ResizeObserver(()=>document.documentElement.style.setProperty('--review-banner-height',banner.offsetHeight+'px')).observe(banner);
    });
    document.addEventListener('click',event=>{
        const button=event.target.closest('button');
        if(button?.getAttribute('onclick')?.includes('/auth/google')){event.preventDefault();event.stopImmediatePropagation();sessionStorage.setItem('fpvgate_admin_token','local-review-only');location.href='/admin/';}
    },true);
})();
