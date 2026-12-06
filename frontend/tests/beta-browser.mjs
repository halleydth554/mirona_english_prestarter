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
    await see('Your name');
    assert.ok(await value('document.querySelector("fieldset").disabled && !document.body.innerText.includes("Student code")'));
    if (width === 390 || width === 1440) await image('student-login-' + width, directory);
  }
  assert.ok(await value('document.querySelector(".staff-sign-in").href.endsWith("/mirona_english_prestarter/auth.html#teacher")'));
  await go(beta + 'auth.html#teacher', 'Teacher Login');
  await image('teacher-login-1440', directory);
  const { identifier } = await rpc('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    if (!location.pathname.startsWith('/mirona_english_prestarter/') || !location.search.includes('ui-fixture')) return;
    const host='http://127.0.0.1:45431';
    const staff=['/auth.html','/management.html'].some(page=>location.pathname.endsWith(page));
    const staffRole=location.search.includes('admin-fixture') ? 'admin' : 'teacher';
    const id='00000000-0000-4000-8000-000000000001', org='00000000-0000-4000-8000-000000000002';
    const user={id, aud:'authenticated', role:'authenticated', email:'ui@example.test', app_metadata:{}, user_metadata:{}};
    const payload=btoa(JSON.stringify({sub:id,exp: Math.floor(Date.now()/1000)+3600})).replace(/=+$/,'');
    const key='mirona-v2:auth:local:'+new URL(host).host;
    if(staff) sessionStorage.setItem(key,JSON.stringify({access_token:'e30.'+payload+'.fixture',refresh_token:'browser-fixture',expires_at:Math.floor(Date.now()/1000)+3600,user}));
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
    let classRequests=0;
    const recoverEmptyClassList=location.search.includes('verify-empty-classes');
    let names=Array.from({length:7},(_,i)=>({id:'learner-'+i,display_name:'Fixture learner '+(i+1),student_code:'UI-0'+(i+1),status:'active'}));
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
        case 'fixture.png':return new Response(Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP2sAAAAASUVORK5CYII='),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png'}});
        case 'public_student_explore':return json([{id:'item-1',text:'Reviewed text',
          ...(location.search.includes('published-explore') && args.p_version==='version-1' ? {explore:numberExplore} : {})}]);
        case 'classes':return json([{id:'fixture-class',title:'Fixture class'}]);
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
        case 'beta_roster':return json(names);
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
    await go(fixture, 'Your name');
    await waitFor('!document.querySelector("fieldset").disabled', 'school connection');
    await viewport(1440, 920);
    await image('student-login-1440-ui-fixture', directory);
    await viewport(390, 920, true);
    await image('student-login-390-ui-fixture', directory);
    await fill('input[name=name]', '  Fixture   learner ');
    await click('Let’s Go');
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
    await value('document.querySelector(".beta-welcome summary").click()');
    await click('Switch Student');
    await waitFor('!document.querySelector("fieldset").disabled', 'student switch');
    assert.ok(await value('!localStorage.getItem("mirona-v2:basic-learner")'));
    await fill('input[name=name]', 'Another learner');
    await value('document.querySelector("input[type=checkbox]").click()');
    await click('Let’s Go');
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
      await fill('.beta-panel input[type=number]', '3');
      await image('builder-' + (i + 1) + '-ui-fixture', directory);
      await click('Duplicate', '.beta-panel fieldset fieldset button');
      await waitFor('document.querySelectorAll(".beta-panel fieldset fieldset").length === 2', 'duplicated challenge');
      await click('Move up', '.beta-panel fieldset fieldset button');
      await click('Remove', '.beta-panel fieldset fieldset button');
      await click('Preview as student');
      await see('3 questions');
      await image('preview-ui-fixture', directory);
      await click('Save Draft');
      await waitFor('document.querySelector(".beta-panel details")?.textContent.includes("Version 1 · Draft") && document.querySelector(".beta-panel input[type=number]")?.value === "3"', 'saved draft and version history');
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
    await click('Preview as student');
    await waitFor('!!document.querySelector(".beta-panel .beta-panel .bank-question-details svg")', 'selected released bank preview');
    await click('Save Draft');
    await see('Version 1 saved as a draft.');
    await go(beta + 'auth.html?ui-fixture=1&admin-fixture=1#admin/teachers', 'Fixture teacher');
    await see('Connect an account');
    await click('Curriculum');
    await see('Fixture curriculum entry');
    await rpc('Page.reload');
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
    await go(beta + 'management.html?ui-fixture=1&admin-fixture=1#/admin/bank-editor', 'Assignment questions');
    await viewport(390, 920, true);
    await bounds(390);
  } finally {
    await rpc('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
  console.log('PASS Beta login, Basic Practice restore/switch/offline, activation routing, and staff draft forms. Synthetic browser UI fixtures, no Supabase acceptance.');
}
