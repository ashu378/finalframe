'use client';

import { useRef, useState } from 'react';
import { useAction, useMutation, useQuery } from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../convex/_generated/dataModel';
import { Button } from '@/components/ui/button';

type TakeId = Id<'shotVersions'>;
type ShotId = Id<'shots'>;
type Option = {takeId:TakeId;shotId:ShotId;action?:string;startSeconds?:number;endSeconds?:number;jobStatus?:string;draftId?:TakeId};
type Quote = {estimateId:Id<'estimates'>;quoteHash:string;providerHoldMicros:number;totalCredits:number;expiresAt:number};
const optionRef=makeFunctionReference<'query',{takeId:TakeId},Option|null>('automaticPerformanceRepair:generatedOption');
const estimateRef=makeFunctionReference<'action',{takeId:TakeId;afterFootageSearch:true},Quote>('storyActionRepairs:estimate');
const confirmRef=makeFunctionReference<'mutation',{estimateId:Id<'estimates'>;quoteHash:string},unknown>('generationJobs:createReviewedTake');

export function GeneratedActionRepair({takeId,reviewHref}:{takeId:TakeId;reviewHref:(target:{shotId:ShotId;shotVersionId:TakeId})=>string}) {
  const option=useQuery(optionRef,{takeId});
  const estimate=useAction(estimateRef),confirm=useMutation(confirmRef);
  const pending=useRef(false);
  const [busy,setBusy]=useState(false),[quote,setQuote]=useState<Quote|null>(null),[error,setError]=useState('');
  if(!option)return null;
  if(option.jobStatus){
    if(option.draftId)return <div className="space-y-2">
      <p role="status">A draft is ready to review. Play the movement and voices yourself, or see the separate price for an AI picture check before approving the take.</p>
      <a className="ff-button-primary" href={reviewHref({shotId:option.shotId,shotVersionId:option.draftId})}>Review generated take</a>
    </div>;
    const stopped=['FAILED','CANCELED','CANCELLED','RECONCILIATION_REQUIRED'].includes(option.jobStatus);
    return <p role="status">{stopped?'This repair stopped. Open Videos in progress for its saved status and recovery options.':'FinalFrame is making the new movement. You can leave this page and return to the saved take.'}</p>;
  }
  async function proceed(){
    if(pending.current)return;
    pending.current=true;setBusy(true);setError('');
    try{
      if(quote){
        if(Date.now()>=quote.expiresAt)throw new ConvexError('This price expired. Check the current cost before continuing.');
        await confirm({estimateId:quote.estimateId,quoteHash:quote.quoteHash});
        setQuote(null);
      }else{
        const next=await estimate({takeId,afterFootageSearch:true});
        if(!Number.isSafeInteger(next.providerHoldMicros)||next.providerHoldMicros<=0||!Number.isFinite(next.totalCredits)||
           next.totalCredits<0||!Number.isFinite(next.expiresAt)||next.expiresAt<=Date.now()||!next.estimateId||!next.quoteHash)
          throw new Error('Invalid repair estimate');
        setQuote(next);
      }
    }catch(cause){
      setQuote(null);
      setError(cause instanceof ConvexError&&typeof cause.data==='string'?cause.data:'The repair could not proceed. Check the saved job, available credits and source recording before requesting a new price.');
    }finally{pending.current=false;setBusy(false);}
  }
  return <div className="space-y-2 border-t border-border pt-3">
    <h6 className="font-semibold">Generate the missing movement</h6>
    <p className="text-sm">{option.action} FinalFrame will edit {option.startSeconds?.toFixed(2)}–{option.endSeconds?.toFixed(2)} seconds in a separate take and keep the original recording.</p>
    {quote&&<p className="text-sm">{quote.totalCredits} credits · maximum provider hold ${(quote.providerHoldMicros/1e6).toFixed(4)}</p>}
    <Button type="button" disabled={busy} onClick={()=>void proceed()}>{busy?'Checking…':quote?'Confirm and generate movement':'See price for new movement'}</Button>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
