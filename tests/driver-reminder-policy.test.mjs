import test from "node:test";
import assert from "node:assert/strict";
import {reminderHour,missingDeliveryNotes,isDriverPushEndpoint} from "../lib/driver-reminder-policy.ts";
test("reminders begin at 13 Bratislava in winter and summer",()=>{
  for(const [date,utc] of [["2026-12-11",12],["2026-07-11",11]]){
    assert.equal(reminderHour(new Date(date+"T"+String(utc-1).padStart(2,"0")+":59:59Z")),null);
    assert.equal(reminderHour(new Date(date+"T"+String(utc).padStart(2,"0")+":00:00Z")),13);
  }
  assert.equal(reminderHour(new Date("2026-12-11T22:00:00Z")),23);
  assert.equal(reminderHour(new Date("2026-12-11T23:00:00Z")),null);
});
test("no reminder when all notes are confirmed; pending or unverified still count",()=>{
  const flags=states=>states.map(state=>({state}));
  assert.equal(missingDeliveryNotes(flags(["sent","sent"])),0);
  assert.equal(missingDeliveryNotes(flags(["sent","sending","review","missing"])),3);
});
test("reject non-provider and ambiguous endpoints",()=>{
  for(const url of ["https://fcm.googleapis.com/fcm/send/foo","https://web.push.apple.com/foo","https://a.push.apple.com/foo","https://updates.push.services.mozilla.com/wpush/v2/bar"])
    assert.equal(isDriverPushEndpoint(url),true,url);
  for(const url of ["http://fcm.googleapis.com/fcm/send/foo","https://fcm.googleapis.com.evil.test/fcm/send/foo","https://web.push.apple.com@localhost/test","https://web.push.apple.com:444/foo","https://127.0.0.1/foo","https://fcm.googleapis.com/other/foo"])
    assert.equal(isDriverPushEndpoint(url),false,url);
});
