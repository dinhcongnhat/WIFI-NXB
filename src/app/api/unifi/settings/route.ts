import { legacyMutation } from '@/lib/network/legacy-mutation';
import { withPermission } from '@/lib/api-access';
import { NextRequest, NextResponse } from 'next/server';
import { getUnifiClientFromRequest } from '@/lib/settings';

export const dynamic = 'force-dynamic';

async function handleGET(req: NextRequest) {
  try {
    const client = await getUnifiClientFromRequest(req);
    await client.login();

    const searchParams = req.nextUrl.searchParams;
    const type = searchParams.get('type') || 'networks';

    let data: unknown;

    switch (type) {
      case 'networks':
        data = await client.getNetworks();
        break;
      case 'usergroups':
        data = await client.getUserGroups();
        break;
      case 'firewall':
        data = await client.getFirewallRules();
        break;
      case 'portforwards':
        data = await client.getPortForwards();
        break;
      case 'dhcp':
        data = await client.getDhcpReservations();
        break;
      case 'dpi':
        data = await client.getDpiStats();
        break;
      case 'topology':
        data = await client.getTopology();
        break;
      default:
        data = [];
    }

    await client.logout().catch(() => {});

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Unifi settings error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to fetch settings' },
      { status: 500 }
    );
  }
}

/** Operator-editable fields per object (security audit F-0e4195dca5); anything else never reaches the controller. */
const SETTINGS_FIELDS: Record<string, readonly string[]> = {
  network: ['name', 'purpose', 'vlanId', 'vlanEnabled', 'ipSubnet', 'ipSubnetGw', 'dhcpdEnabled', 'dhcpdStart', 'dhcpdStop', 'dhcpdLease', 'domainName', 'dnsServer1', 'dnsServer2', 'enabled', 'isNat', 'igmpSnooping'],
  usergroup: ['name', 'bandwidthPolicyDown', 'bandwidthPolicyUp', 'qosRateMarkDownEnabled'],
  firewall: ['name', 'enabled', 'ruleset', 'src_ip', 'src_mac', 'src_network', 'src_cidr', 'src_port', 'dst_ip', 'dst_mac', 'dst_network', 'dst_cidr', 'dst_port', 'protocols', 'logging'],
  portforward: ['name', 'src_ip', 'src_port', 'dst_ip', 'dst_port', 'protocol', 'log', 'enabled'],
  dhcp: ['ip', 'mac', 'name', 'leasetime'],
  dpi: ['enabled'],
};
const FIREWALL_ACTIONS = ['accept', 'drop', 'reject'];
function settingsFields(type: string, input: Record<string, unknown>): Record<string, unknown> {
  const keys = Object.hasOwn(SETTINGS_FIELDS, type) ? SETTINGS_FIELDS[type] : [];
  const data: Record<string, unknown> = {};
  for (const key of keys) if (Object.hasOwn(input, key)) data[key] = input[key];
  // The CRUD verb is `action`, so the firewall rule's own action travels as `ruleAction`.
  if (type === 'firewall' && input.ruleAction !== undefined) {
    if (typeof input.ruleAction !== 'string' || !FIREWALL_ACTIONS.includes(input.ruleAction)) throw new Error('Hành động tường lửa không hợp lệ.');
    data.action = input.ruleAction;
  }
  return data;
}

async function handlePOST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, type, id, ...input } = body;
    let data: Record<string, unknown>;
    try {
      data = settingsFields(String(type), input);
      if (type === 'firewall' && action === 'create' && !data.action) throw new Error('Chọn hành động cho quy tắc tường lửa (accept, drop hoặc reject).');
    } catch (error) {
      return NextResponse.json({ success: false, error: (error as Error).message }, { status: 400 });
    }

    const client = await getUnifiClientFromRequest(req);
    await client.login();

    let result: boolean | unknown = null;

    switch (type) {
      case 'network':
        if (action === 'create') {
          result = await client.createNetwork(data as unknown as Parameters<typeof client.createNetwork>[0]);
        } else if (action === 'update' && id) {
          result = await client.updateNetwork(id, data);
        } else if (action === 'delete' && id) {
          result = await client.deleteNetwork(id);
        }
        break;
      case 'usergroup':
        if (action === 'create') {
          result = await client.createUserGroup(data as unknown as Parameters<typeof client.createUserGroup>[0]);
        } else if (action === 'update' && id) {
          result = await client.updateUserGroup(id, data);
        } else if (action === 'delete' && id) {
          result = await client.deleteUserGroup(id);
        }
        break;
      case 'firewall':
        if (action === 'create') {
          result = await client.createFirewallRule(data as unknown as Parameters<typeof client.createFirewallRule>[0]);
        } else if (action === 'update' && id) {
          result = await client.updateFirewallRule(id, data);
        } else if (action === 'delete' && id) {
          result = await client.deleteFirewallRule(id);
        }
        break;
      case 'portforward':
        if (action === 'create') {
          result = await client.createPortForward(data as unknown as Parameters<typeof client.createPortForward>[0]);
        } else if (action === 'update' && id) {
          result = await client.updatePortForward(id, data);
        } else if (action === 'delete' && id) {
          result = await client.deletePortForward(id);
        }
        break;
      case 'dhcp':
        if (action === 'create') {
          result = await client.createDhcpReservation(data as unknown as Parameters<typeof client.createDhcpReservation>[0]);
        } else if (action === 'delete' && id) {
          result = await client.deleteDhcpReservation(id);
        }
        break;
      case 'dpi':
        if (typeof data.enabled === 'boolean') {
          const siteId = client.getCurrentSite();
          result = await client.setDpiEnabled(siteId, data.enabled);
        }
        break;
      case 'speedtest':
        result = await client.runSpeedtest();
        break;
      default:
        await client.logout().catch(() => {});
        return NextResponse.json({ success: false, error: 'Unknown type or action' }, { status: 400 });
    }

    await client.logout().catch(() => {});

    if (result === null) {
      return NextResponse.json({ success: false, error: 'Action failed' }, { status: 400 });
    }

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    console.error('Unifi settings action error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to perform action' },
      { status: 500 }
    );
  }
}

export const GET = withPermission('read', handleGET);
export const POST = withPermission('operate', legacyMutation('UNIFI', handlePOST, handleGET));
