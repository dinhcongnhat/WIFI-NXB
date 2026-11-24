import {describe,it,expect} from 'vitest';
import {shouldRevokeMeetingGuestAccess} from '../src/lib/attendance/meeting-access-policy';

const eligibleObservation={
  managed:true,sessionActive:true,controllerHealthy:true,apOnline:true,targetAp:true,
  ssidMatches:true,wlanMatches:true,stationAuthorized:true,activeNativeGrantCount:1,
  attendanceStatus:null,
};

describe('managed meeting access enforcement policy',()=>{
  it('revokes only a live authorized guest on the managed meeting WLAN without completed attendance',()=>{
    expect(shouldRevokeMeetingGuestAccess(eligibleObservation)).toBe(true);
    // Policy 16/11 15:29: an absence warning is attendance state, not an Internet block.
    expect(shouldRevokeMeetingGuestAccess({...eligibleObservation,attendanceStatus:'ALERT_ABSENT'})).toBe(false);
  });

  it('does not revoke registered attendees, non-meeting networks, stale or ambiguous evidence',()=>{
    const safe=[
      {...eligibleObservation,attendanceStatus:'PRESENT'},
      {...eligibleObservation,attendanceStatus:'TEMPORARY_ABSENT'},
      {...eligibleObservation,managed:false},
      {...eligibleObservation,sessionActive:false},
      {...eligibleObservation,controllerHealthy:false},
      {...eligibleObservation,apOnline:false},
      {...eligibleObservation,targetAp:false},
      {...eligibleObservation,ssidMatches:false},
      {...eligibleObservation,wlanMatches:false},
      {...eligibleObservation,stationAuthorized:false},
      {...eligibleObservation,activeNativeGrantCount:0},
      {...eligibleObservation,activeNativeGrantCount:2},
      {...eligibleObservation,attendanceStatus:'UNKNOWN'},
    ];
    for(const observation of safe)expect(shouldRevokeMeetingGuestAccess(observation)).toBe(false);
  });
});
