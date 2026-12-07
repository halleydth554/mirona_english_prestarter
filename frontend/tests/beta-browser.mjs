import { selectOption } from './chrome-select.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

export async function betaBrowser({ beta, rpc, value, waitFor, go, see, viewport, click, choose, fill, image, bounds }) {
  const directory = resolve('docs/design-review/phase-6d1');
  await mkdir(directory, { recursive: true });
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width, 920, width <= 390);
    await go(beta, 'School sign-in is unavailable');
    await bounds(width);
    await click('Basic Practice', 'summary');
    await see('Your name');
    assert.ok(await value('document.querySelector("fieldset").disabled && !document.body.innerText.includes("Student code")'));
    if (width === 390 || width === 1440) await image('student-login-' + width, directory);
  }
  assert.ok(await value('!document.querySelector(".student-portal a[href*=\"auth.html\"]")'));
  await go(beta + 'auth.html#teacher', 'Teacher Login');
  await image('teacher-login-1440', directory);
  const { identifier } = await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    if (!location.pathname.startsWith('/mirona_english_prestarter/') || !location.search.includes('ui-fixture')) return;
    const host='http://127.0.0.1:45431';
    const staff=['/auth.html','/management.html'].some(page=>location.pathname.endsWith(page));
    const learner=location.search.includes('trusted-fixture');
    const staffRole=location.search.includes('admin-fixture') ? 'admin' : 'teacher';
    const id='00000000-0000-4000-8000-000000000001', org='00000000-0000-4000-8000-000000000002';
    const user={id, aud:'authenticated', role:'authenticated', email:'ui@example.test', app_metadata:{}, user_metadata:{}};
    const payload=btoa(JSON.stringify({sub:id,exp: Math.floor(Date.now()/1000)+3600})).replace(/=+$/,'');
    const key='mirona-v2:auth:local:'+new URL(host).host+(learner?':student':'');
    if(staff||learner) sessionStorage.setItem(key,JSON.stringify({access_token:'e30.'+payload+'.fixture',refresh_token:'browser-fixture',expires_at:Math.floor(Date.now()/1000)+3600,user}));
    const worlds=['Alphabet Island','Number Express','Little Artist Studio'].map((title,i)=>({lesson_id:'lesson-'+i,
      version_id:'version-'+i, version:1, lesson_slug:title.toLowerCase().replaceAll(' ','-'),title,summary:['Letters A–Z','Count and order','Explore five colors'][i],lesson_number:i+1}));
    const spoken=(text)=>({id:text,text,locale:'en-US',kind:'word',contentVersion:1});
    const numberExplore={schema:'mirona-explore-1',kind:'numbers',content:{
      cards:Array.from({length:20},(_,i)=>({id:'number-'+i,n:i+1,word:'Number '+(i+1),audio:spoken('Number '+(i+1))})),
      patterns:[{id:'pattern',question:spoken('What number is it?'),answer:spoken('It is eleven.'),number:11,visual:'Ticket'}],
      additions:[[7,7]],additionAudio:[spoken('Seven plus seven equals fourteen.')]}};
    worlds[0].cover_bucket='mirona-approved-v2';
    worlds[0].cover_key='covers/fixture.png';
    let drafts={};
    let pendingQuestion;
    let approvedQuestion;
    let curriculumStatus='archived';
    const classLessons={'fixture-class':new Set(['version-0']),'fixture-other-class':new Set(['version-0','version-1'])};
    let videoPolicy, consent=false;
    let videoPublished=false, videoSubmitted=false, readinessChecks=0;
    const videoActivity={id,revision:1,published:true,title:'Say the words on video',instructions:'Say two words.',reference_url:null,
      camera:false,upload:true,retakes:true,max_seconds:null,max_bytes:null,due_at:null};
    const practice={session_id:id,completed:false,answered:0,first_correct:0,attempts:0,total:2,question:{
      ordinal:1,prompt:'Choose the picture word',imageKey:'covers/fixture.png',visual:{kind:'asset',assetId:'synthetic',alt:'Fixture picture'},
      options:[{id:'a',label:'Van'},{id:'b',label:'Book'}]}};
    let classRequests=0;
    const recoverEmptyClassList=location.search.includes('verify-empty-classes');
    let names=Array.from({length:7},(_,i)=>({id:'learner-'+i,enrollment_id:'enrollment-'+i,
      display_name:'Fixture learner '+(i+1),student_code:'UI-0'+(i+1),status:'active'}));
    const actualFetch=window.fetch.bind(window);
    const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
    window.fetch=async(input,init)=>{
      const url=new URL(typeof input==='string'||input instanceof URL? input:input.url,location.href);
      if(url.pathname.endsWith('/auth-config.json'))return json({environment:'local',url:host,publishableKey:'sb_publishable_ui_fixture',webOrigin:location.origin});
      if(url.origin!==host)return actualFetch(input,init);
      const endpoint=url.pathname.split('/').at(-1), args=typeof init?.body==='string'?JSON.parse(init.body):{};
      switch(endpoint){
        case 'environment':return json('local');
        case 'user':return json(user);
        case 'me':return json([{org_id:org,profile_id:id,display_name:'Fixture staff member',role:staffRole,status:'active'}]);
        case 'student_login_classes':
          if(recoverEmptyClassList && ++classRequests===1)return json({},503);
          if(recoverEmptyClassList && classRequests===2)return json([]);
          return json([{id,title:'Fixture class'}]);
        case 'mirona-auth':return json({ok:true});
        case 'public_student_worlds':return json(worlds);
        case 'student_portal_session':return json({status:'active',expires_at:new Date(Date.now()+3600000).toISOString(),
          identity:{org_id:org,profile_id:id,display_name:'Trusted fixture learner',role:'student',status:'active'}});
        case 'beta_student_home':return json({class_name:'Fixture class',assignments_enabled:true,worlds});
        case 'video_student_assignment':return json(learner ? {assignment:videoActivity,drive_ready:true,consent:true,notice:'Fixture notice',
          submission:videoSubmitted ? {status:'submitted'} : null} : null);
        case 'video_assignment_editor':return json(videoPublished?videoActivity:null);
        case 'video_assignment_readiness':return json(++readinessChecks===1?'policy_required':'ready');
        case 'video_save_assignment':videoPublished=args.p_publish;return json(1);
        case 'begin':return json({id,offset:0,status:'uploading'});
        case 'resume':return json({id,offset:0,status:'uploading'});
        case 'chunk':videoSubmitted=true;return json({id,offset:init.body.size,status:'submitted'});
        case 'beta_explore':return json([{id:'item-1',text:'Reviewed text'}]);
        case 'local_assigned_challenges':return json([{revision:1,challenge:1,count:2,exercise:'look-and-choose',
          started:false,completed:false,attempt_no:1,attempt_limit:2,can_retake:true}]);
        case 'open_local_practice':return json(args.p_attempt===2
          ? {...practice,session_id:'second-attempt-fixture',total:1,question:{...practice.question,prompt:'Choose the picture word again'}} : practice);
        case 'answer_local_practice':return json(args.p_session==='second-attempt-fixture'
          ? {...practice,correct:true,completed:true,question:null,total:1,first_correct:1,answered:1,attempts:1}
          : args.p_ordinal===1
          ? {...practice,correct:true,first_correct:1,answered:1,attempts:1,question:{ordinal:2,prompt:'Choose the word again',options:practice.question.options}}
          : {...practice,correct:true,completed:true,question:null,first_correct:2,answered:2,attempts:2});
        case 'fixture.png':return new Response(Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP2sAAAAASUVORK5CYII='),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png'}});
        case 'public_student_explore':return json([{id:'item-1',text:'Reviewed text',
          ...(location.search.includes('published-explore') && args.p_version==='version-1' ? {explore:numberExplore} : {})}]);
        case 'classes':return json([{id:'fixture-class',title:'Fixture class'},
          ...(staffRole==='admin'?[{id:'fixture-other-class',title:'Fixture other class'}]:[])]);
        case 'teachers':return json([{id,profiles:{display_name:'Fixture teacher',status:'active'}}]);
        case 'account_connection_profiles':return json([{profile_id:id,display_name:'Unconnected fixture profile',roster_code:null}]);
        case 'lesson_versions':return json([{id,version:1,title:'Fixture curriculum entry',summary:'A reviewed lesson',status:curriculumStatus,
          lesson:{live_version_id:curriculumStatus==='published'?id:null}}]);
        case 'lesson_republish_status':return json(curriculumStatus==='archived' ? [{version_id:id,republish_status:'available'}] : []);
        case 'release_lesson':if(args.p_action==='republish')curriculumStatus='published';return json(null);
        case 'question_versions':return json(url.searchParams.has('payload->>targetVersion') ?
          [url.searchParams.get('status')==='eq.published' ? approvedQuestion : pendingQuestion].filter(Boolean) :
          [{id,registry_key:'matching-pairs',skill_key:'letters',difficulty:'starter',version:1,status:'draft'}]);
        case 'submit_assignment_question':
          pendingQuestion={id,payload:{prompt:args.p_prompt,correctOption:String(args.p_correct),
            options:args.p_options.map((label,i)=>({id:String(i+1),label}))}};
          return json(id);
        case 'publish_assignment_question':approvedQuestion=pendingQuestion;pendingQuestion=undefined;return json(null);
        case 'beta_worlds':return json(worlds);
        case 'staff_class_worlds':return json(worlds);
        case 'class_curriculum':return json(worlds.map(world=>({...world,included:classLessons[args.p_class]?.has(world.version_id)??false})));
        case 'set_class_curriculum_lesson':
          if(args.p_included)classLessons[args.p_class].add(args.p_version);
          else classLessons[args.p_class].delete(args.p_version);
          return json(null);
        case 'beta_roster':return json(names);
        case 'remove_student_from_class':names=names.filter(n=>n.enrollment_id!==args.p_enrollment);return json(null);
        case 'video_admin_setup_status':return json({can_manage:true,version:videoPolicy?.version??null,
          notice:videoPolicy?.notice??null,drive_ready:false,current_permission:!!args.p_student&&consent,
          can_withdraw:!!args.p_student&&consent});
        case 'video_set_policy':videoPolicy={version:args.p_version,notice:args.p_notice};return json(null);
        case 'video_record_verified_consent':consent=args.p_version===videoPolicy?.version;return json(null);
        case 'beta_rename_student':names=names.map(n=>n.id===args.p_student?{...n,display_name:args.p_name}:n);return json(null);
        case 'beta_assignment_editor':return json(location.search.includes('bank-fixture') ? {
          available:{'balloon-pop':1,'look-and-choose':1},can_select_questions:true,can_publish:false,versions:drafts[args.p_version]??[],
        } : {available: {'matching-pairs':12,'count-and-match':10,'coloring-game':15},can_publish:false,versions:drafts[args.p_version]??[]});
        case 'assignment_bank_questions':return json([{id,prompt:'Pick a painted balloon',
          options:[{id:'red',label:'Red balloon',paint:{color:'red',mark:'balloon'}},{id:'blue',label:'Blue balloon'}],
          visual:{kind:'scene',items:[{id:'star',label:'Purple star',paint:{color:'purple',mark:'star'}}]}}]);
        case 'beta_save_assignment':drafts[args.p_version]=[{revision:(drafts[args.p_version]?.length??0)+1,published:false,
          lesson_version_id:args.p_version,challenges:args.p_challenges},...(drafts[args.p_version]??[])];return json(1);
        case 'beta_results':return json([]);
        case 'close_session':return json(null);
        case 'logout':return json({});
        default:return json({message:'Fixture API route unavailable'},404);
      }
    };
  })()` });
  try {
    await go(beta + '?ui-fixture=1&verify-empty-classes=1', 'The class list could not be loaded.');
    await click('Try again');
    await see('No classes are open for Basic Practice yet.');
    assert.ok(await value('document.querySelector("fieldset").disabled'));
    await click('Check again');
    await waitFor('!document.querySelector("fieldset").disabled', 'student sign-in recovers when a class opens');
    const fixture = beta + '?ui-fixture=1';
    await go(fixture, 'Ready to learn?');
    assert.ok(await value('!document.querySelector(".student-entry details").open'));
    await click('Basic Practice', 'summary');
    await waitFor('!document.querySelector("fieldset").disabled', 'school connection');
    await viewport(1440, 920);
    await image('student-login-1440-ui-fixture', directory);
    await viewport(390, 920, true);
    await image('student-login-390-ui-fixture', directory);
    await fill('input[name=name]', '  Fixture   learner ');
    await click('Start practice');
    await see('My Learning Worlds');
    await see('Hello, Fixture learner!');
    await see('Class: Fixture class');
    await waitFor('document.querySelector(".beta-worlds .beta-cover img")?.src.startsWith("blob:")', 'approved public cover in Basic Practice');
    assert.equal(await value('document.querySelectorAll(".beta-worlds article").length'), 3);
    assert.ok(await value('!(/Alphabet Warm-up|Teacher review|Rewards/.test(document.body.innerText))'));
    await bounds(390);
    await image('homepage-390-ui-fixture', directory);
    await viewport(1440, 920);
    await image('homepage-1440-ui-fixture', directory);
    await go(fixture + '#student/lessons/number-express', 'Reviewed text');
    await rpc('Page.reload');
    await see('Reviewed text');
    await value('Object.defineProperty(navigator,"onLine",{configurable:true,value:false}); window.dispatchEvent(new Event("offline")); true');
    await see('You’re offline.');
    await see('Reviewed text');
    await value('delete navigator.onLine; window.dispatchEvent(new Event("online")); true');
    await go(fixture, 'My Learning Worlds');
    await see('Continue Number Express');
    assert.ok(await value('!document.querySelector(".beta-welcome button")'));
    await value('localStorage.removeItem("mirona-v2:basic-learner")');
    await rpc('Page.reload');
    await see('Ready to learn?');
    await click('Basic Practice', 'summary');
    await waitFor('!document.querySelector("fieldset").disabled', 'Basic Practice available after clearing browser data');
    await fill('input[name=name]', 'Another learner');
    await value('document.querySelector("input[type=checkbox]").click()');
    await click('Start practice');
    await see('Hello, Another learner!');
    assert.ok(await value('!localStorage.getItem("mirona-v2:basic-learner") && sessionStorage.getItem("mirona-v2:basic-learner")'));
    await go(beta + '?ui-fixture=1&published-explore=1#student/lessons/number-express', 'Number Library');
    await see('Addition Train');
    await click('12', '.number-picker button');
    await waitFor('document.querySelector(".number-ticket strong")?.textContent === "Number 12"', 'public number controls');
    await rpc('Page.navigate', { url: fixture + '#activate/invalid-ui-fixture' });
    await see('Set up this device');
    assert.equal(await value('location.hash'), '');
    assert.equal(await value('document.querySelector(".student-entry button").disabled'), true);
    await go(beta + '?ui-fixture=1&trusted-fixture=1#student/lessons/alphabet-island', 'Start Challenge');
    assert.ok(await value('!Array.from(document.querySelectorAll("a, button")).some(control => /^(Teacher \\/ Admin Login|Switch Student|Log out)$/.test(control.textContent.trim()))'));
    await see('Say the words on video');
    await waitFor('!!document.querySelector(".video-panel input[type=file]")', 'video file picker');
    await value(`(() => {
      const field=document.querySelector(".video-panel input[type=file]");
      const files=new DataTransfer();
      files.items.add(new File([new Uint8Array([1,2,3])],"fixture.webm",{type:"video/webm"}));
      field.files=files.files;field.dispatchEvent(new Event("change",{bubbles:true}));
    })()`);
    await click('Submit video');
    await see('Your video was sent to your teacher.');
    await click('Start Challenge');
    await value('document.querySelector(".beta-assigned-practice section[aria-label]").querySelector("button").click()');
    await see('Choose the picture word');
    await waitFor('!!document.querySelector(".beta-assigned-practice img[src^=blob]")', 'assigned practice approved image');
    await viewport(390, 920, true);
    await bounds(390);
    assert.equal(await value('getComputedStyle(document.querySelector(".assigned-question .choice-board")).display'), 'grid');
    await value('document.querySelector(".beta-assigned-practice").scrollIntoView({block:"start"})');
    await image('assigned-practice-390-ui-fixture', directory);
    await click('Van');
    await click('How to Play');
    await click('Close Help');
    assert.ok(await value('!!document.querySelector(".assigned-question button[aria-pressed=true]")'));
    await click('Check answer');
    await see('Nice work!');
    await see('Choose the picture word');
    await click('Next question');
    await see('Choose the word again');
    await click('Van');
    await click('Check answer');
    await see('2 of 2 correct on the first try');
    await click('Try again', '.assigned-result button');
    await see('Attempt 2 of 2');
    await see('Choose the picture word again');
    await waitFor('!!document.querySelector(".beta-assigned-practice img[src^=blob]")', 'retake approved image');
    await click('Van');
    await click('Check answer');
    await see('1 of 1 correct on the first try');
    assert.ok(await value('!document.querySelector(".assigned-result button")'));
    await viewport(1440, 920);
    await go(beta + 'auth.html?ui-fixture=2#teacher', 'Teacher workspace');
    await see('Open My Class');
    await image('teacher-overview-ui-fixture', directory);
    await click('My Class');
    await see('Fixture learner 7');
    await image('roster-ui-fixture', directory);
    await value('document.querySelector(".beta-reading details summary").click()');
    await image('edit-roster-ui-fixture', directory);
    await fill('.beta-reading details[open] input', 'Edited fixture learner');
    await click('Save name');
    await see('Edited fixture learner');
    await click('Assignments');
    for (const [i, exercise] of ['matching-pairs', 'count-and-match', 'coloring-game'].entries()) {
      await selectOption(rpc, value, '.beta-panel select', i);
      await waitFor('document.querySelector(".beta-panel fieldset[data-lesson]")?.dataset.lesson === ' +
        JSON.stringify('lesson-' + i), 'assignment configuration for the selected fixture lesson');
      await click('Add challenge');
      await choose('.beta-panel fieldset select', exercise);
      await fill('.beta-panel input[name=question-count]', '3');
      await image('builder-' + (i + 1) + '-ui-fixture', directory);
      await click('Duplicate', '.beta-panel fieldset fieldset button');
      await waitFor('document.querySelectorAll(".beta-panel fieldset fieldset").length === 2', 'duplicated challenge');
      await click('Move up', '.beta-panel fieldset fieldset button');
      await click('Remove', '.beta-panel fieldset fieldset button');
      await click('Preview as student');
      await see('3 questions');
      await image('preview-ui-fixture', directory);
      await click('Save Draft');
      await waitFor('document.querySelector(".beta-panel details")?.textContent.includes("Version 1 · Draft") && document.querySelector(".beta-panel input[name=question-count]")?.value === "3"', 'saved draft and version history');
      await value('document.querySelector(".beta-panel details summary").click()');
      await see('Version 1 · Draft');
      assert.ok(await value('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Publish Changes").disabled'));
      await image('history-ui-fixture', directory);
    }
    await click('Student Results');
    await see('No reviewed school results are available');
    await image('results-ui-fixture', directory);
    await click('Reports');
    await see('Download class roster CSV');
    await go(beta + 'auth.html?ui-fixture=1&bank-fixture=1#teacher/assignments', 'Choose from Question Bank');
    await click('Add challenge');
    await see('Pick a painted balloon');
    await waitFor('!!document.querySelector(".assignment-bank-picker .scene-objects svg") && !!document.querySelector(".bank-question-options svg")', 'released bank scene and choices');
    await value('document.querySelector(".assignment-bank-picker input[type=checkbox]").click()');
    await choose('select[name=attempt-policy]', 'unlimited');
    await click('Preview as student');
    await waitFor('!!document.querySelector(".beta-panel .beta-panel .bank-question-details svg")', 'selected released bank preview');
    await click('Save Draft');
    await see('Version 1 saved as a draft.');
    await waitFor('document.querySelector("select[name=attempt-policy]")?.value==="unlimited"', 'saved unlimited attempt policy');
    await click('Video Submission activity', 'summary');
    await see('Ask an administrator to save the guardian consent policy');
    assert.ok(await value('document.querySelector(".video-panel button[value=publish]").disabled'));
    await fill('.video-panel input[name=title]', 'Say the words on video');
    await fill('.video-panel textarea[name=instructions]', 'Say two words.');
    await click('Check setup again');
    await see('Video homework is ready to publish for this class.');
    await click('Publish video assignment');
    await see('Video assignment published.');
    await go(beta + 'auth.html?ui-fixture=1&admin-fixture=1#admin/teachers', 'Fixture teacher');
    await see('Connect an account');
    await click('Curriculum');
    await see('Fixture class curriculum');
    await value('window.confirm = () => true');
    await click('Remove from class', '.live-staff-content section button');
    await see('Lesson removed from Fixture class.');
    await choose('.live-staff-content label select', 'fixture-other-class');
    await see('Fixture other class curriculum');
    await waitFor('document.querySelector(".live-staff-content section li")?.textContent.includes("In this class")', 'other class still has its lesson');
    await choose('.live-staff-content label select', 'fixture-class');
    await see('Fixture class curriculum');
    await waitFor('document.querySelector(".live-staff-content section li")?.textContent.includes("Available to add")', 'first class retained its own change');
    await click('School lesson library', 'summary');
    await see('Fixture curriculum entry');
    await rpc('Page.reload');
    await see('Fixture class curriculum');
    await click('School lesson library', 'summary');
    await see('Fixture curriculum entry');
    await value('window.confirm = () => true');
    await see('Republish lesson');
    await click('Republish lesson');
    await see('Archive lesson');
    await click('Question Bank');
    await see('matching pairs');
    await choose('.live-staff-content select', 'version-0');
    await fill('textarea[name=prompt]', 'Choose a word');
    for (const [index, option] of ['Tree', 'Book', 'Turtle', 'Rain'].entries()) {
      await fill('fieldset > label:nth-of-type(' + (index + 2) + ') input[name=option]', option);
    }
    await choose('select[name=correct]', '2');
    await click('Submit question for review');
    await see('Book (correct)');
    await value('window.confirm = () => true');
    await click('Approve question');
    await see('Teachers can now use it in assignment drafts.');
    await see('Correct answer: Book');
    await click('Students');
    await see('Fixture learner 1');
    await value('Array.from(document.querySelectorAll("summary")).find(el=>el.textContent==="Guardian video permission").click()');
    await see('Save the guardian consent policy in Settings');
    await click('Save the guardian consent policy in Settings');
    await click('Video homework setup', 'summary');
    await see('Save the guardian consent policy before recording permission or verifying Drive.');
    assert.ok(await value('Array.from(document.querySelectorAll("button")).find(el=>el.textContent==="Verify private Google Drive").disabled'));
    await fill('input[name=version]', 'fixture-v1');
    await click('Save video consent policy');
    await see('Current consent policy: fixture-v1');
    assert.equal(await value('document.querySelector("input[name=version]").value'), 'fixture-v1');
    await click('Students');
    await see('Fixture learner 1');
    await value('Array.from(document.querySelectorAll("summary")).find(el=>el.textContent==="Guardian video permission").click()');
    await see('Permission has yet to be recorded for fixture-v1.');
    await click('Record verified permission');
    await see('Permission recorded for fixture-v1.');
    await click('Remove from this class', 'summary');
    await click('Remove learner');
    await waitFor('!document.body.innerText.includes("Fixture learner 1") && document.body.innerText.includes("Fixture learner 2")', 'refreshed roster after ending enrollment');
    await go(beta + 'management.html?ui-fixture=1&admin-fixture=1#/admin/bank-editor', 'Assignment questions');
    await viewport(390, 920, true);
    await bounds(390);
  } finally {
    await rpc('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
  console.log('PASS Beta entry, Basic Practice restore and offline use, activation routing, and staff draft forms. Synthetic browser UI fixtures, no Supabase acceptance.');
}
