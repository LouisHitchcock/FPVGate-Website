// Rebuild the site when the catalogue changes in the admin portal.
//
// The site's product preview pages are generated from /products when GitHub
// Pages deploys. Instead of deploying on a timer, a successful product change
// here starts the deploy workflow. The workflow's concurrency group keeps at
// most one run going and one waiting, so a burst of edits costs two runs.
//
// Needs the GITHUB_DEPLOY_TOKEN secret: a fine-grained token for
// LouisHitchcock/FPVGate-Website with "Actions: Read and write" only. Without
// it nothing is triggered and the store works as before.

export const WORKFLOW_URL =
    'https://api.github.com/repos/LouisHitchcock/FPVGate-Website/actions/workflows/deploy.yml/dispatches';

// Admin routes that change what /products returns: create, update, images,
// archive and delete. Reads (GET, including the stock log) never trigger.
export function changesCatalogue(request, response) {
    if (!['POST', 'PUT', 'DELETE'].includes(request.method)) return false;
    if (!response || response.status >= 400) return false;
    return /^\/api\/inventory(\/|$)/.test(new URL(request.url).pathname);
}

export async function requestSiteRebuild(env, fetcher = fetch) {
    if (!env.GITHUB_DEPLOY_TOKEN) return false;
    const response = await fetcher(WORKFLOW_URL, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${env.GITHUB_DEPLOY_TOKEN}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'fpvgate-store',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ ref: 'main' })
    });
    if (response.status !== 204) {
        console.error('Site rebuild request failed', response.status, await response.text());
        return false;
    }
    return true;
}

// Never let a failed trigger affect the admin request that caused it.
export function rebuildSiteAfter(request, response, env, ctx, fetcher = fetch) {
    if (!changesCatalogue(request, response)) return;
    const pending = requestSiteRebuild(env, fetcher)
        .catch(error => { console.error('Site rebuild request failed', error); return false; });
    if (ctx && ctx.waitUntil) ctx.waitUntil(pending);
    return pending;
}
