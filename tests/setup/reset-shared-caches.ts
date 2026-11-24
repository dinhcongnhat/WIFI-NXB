import {beforeEach} from 'vitest';
// Import only the dependency-free registry: importing cache owners here would
// load real modules before a test file's vi.mock() declarations apply.
import {resetSharedCaches} from '@/lib/network/shared-cache-registry';
beforeEach(()=>resetSharedCaches());
