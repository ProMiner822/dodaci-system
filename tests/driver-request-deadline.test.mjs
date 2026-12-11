import test from "node:test";
import assert from "node:assert/strict";
import {withDeadline} from "../app/vodic/request-deadline.ts";

test("passes through a completed request without aborting it",async()=>{
  let signal;
  assert.equal(await withDeadline(100,async s=>{signal=s;return "sent";}),"sent");
  assert.equal(signal.aborted,false);
});

test("bounds a stalled response body even if the request ignores abort",async()=>{
  let signal,sendCalls=0;
  await assert.rejects(withDeadline(10,async s=>{
    signal=s;sendCalls++;
    return new Promise(()=>{});
  }),{name:"TimeoutError"});
  assert.equal(signal.aborted,true);
  assert.equal(sendCalls,1);
});

test("a late original send is not reinvoked; its state can be checked separately",async()=>{
  let finish,sendCalls=0,readCalls=0,state="sending";
  await assert.rejects(withDeadline(10,async()=>{
    sendCalls++;
    return new Promise(resolve=>{finish=()=>{state="sent";resolve(state);};});
  }),{name:"TimeoutError"});
  finish();
  assert.equal(await withDeadline(100,async()=>{readCalls++;return state;}),"sent");
  assert.deepEqual({sendCalls,readCalls},{sendCalls:1,readCalls:1});
});
