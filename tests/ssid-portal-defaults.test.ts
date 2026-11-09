import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({campaign:vi.fn(),ownCampaign:vi.fn(),template:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{campaign:{findFirst:m.campaign,findUnique:m.ownCampaign},template:{findFirst:m.template}}}));
import {resolveSsidPortalDefaults} from '@/lib/network/ssid-portal-defaults';
beforeEach(()=>{vi.resetAllMocks();m.campaign.mockResolvedValue(null);m.ownCampaign.mockResolvedValue(null);m.template.mockResolvedValue({id:'fallback'});process.env.NEXT_PUBLIC_APP_URL='https://wifi.nxbctqg.net';});
it('uses the latest effective published portal campaign for this site',async()=>{
 m.campaign.mockResolvedValue({templateId:'t1',redirectUrl:'https://www.nxbctqg.org.vn/news'});
 expect(await resolveSsidPortalDefaults({portal:{enabled:true},site:'default'})).toEqual({templateId:'t1',redirectUrl:'https://www.nxbctqg.org.vn/news'});
 expect(m.campaign.mock.calls[0][0]).toMatchObject({where:{active:true,portalEnabled:true,template:{publishedRevisionId:{not:null}},OR:[{unifiSite:'default'},{unifiSite:null}]},orderBy:[{updatedAt:'desc'},{id:'desc'}]});
});
it('falls back to a published template and approved homepage',async()=>{
 expect(await resolveSsidPortalDefaults({portal:{enabled:true},site:'default'})).toEqual({templateId:'fallback',redirectUrl:'https://www.nxbctqg.org.vn/'});
 expect(m.template).toHaveBeenCalledWith(expect.objectContaining({where:{publishedRevisionId:{not:null}},orderBy:[{publishedRevision:{createdAt:'desc'}},{id:'desc'}]}));
});
it('fails before creation when no published template exists',async()=>{m.template.mockResolvedValue(null);await expect(resolveSsidPortalDefaults({portal:{},site:'default'})).rejects.toThrow();});
it.each([{templateId:''},{templateId:null},{templateId:42},{redirectUrl:''},{redirectUrl:'javascript:alert(1)'},{redirectUrl:null},{redirectUrl:'https://wifi.nxbctqg.net/portal?again=1'}])('rejects invalid explicit values %j',async portal=>{await expect(resolveSsidPortalDefaults({portal,site:'default'})).rejects.toThrow();});
it('canonicalizes old internal URLs and replaces inherited portal loops with the approved homepage',async()=>{
 m.campaign.mockResolvedValue({templateId:'t1',redirectUrl:'https://solutionai.com.vn/news?item=1'});expect((await resolveSsidPortalDefaults({portal:{},site:'default'})).redirectUrl).toBe('https://wifi.nxbctqg.net/news?item=1');
 m.campaign.mockResolvedValue({templateId:'t1',redirectUrl:'https://solutionai.com.vn/portal'});expect((await resolveSsidPortalDefaults({portal:{},site:'default'})).redirectUrl).toBe('https://www.nxbctqg.org.vn/');
});
it('reuses a saved snapshot without consulting newer defaults and recovers legacy operations from their own campaign',async()=>{
 const snapshot={templateId:'saved',redirectUrl:'https://www.nxbctqg.org.vn/saved'};
 expect(await resolveSsidPortalDefaults({portal:{},site:'default',snapshot})).toEqual(snapshot);expect(m.campaign).not.toHaveBeenCalled();
 m.ownCampaign.mockResolvedValue({templateId:'original',redirectUrl:'https://www.nxbctqg.org.vn/original'});
 expect(await resolveSsidPortalDefaults({portal:{},site:'default',campaignId:'saved-id'})).toEqual({templateId:'original',redirectUrl:'https://www.nxbctqg.org.vn/original'});expect(m.campaign).not.toHaveBeenCalled();
});
