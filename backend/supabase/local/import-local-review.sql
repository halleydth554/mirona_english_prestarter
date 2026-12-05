begin;
do $$
declare
  school constant uuid:='60000000-0000-4000-8000-000000000001';
  editor constant uuid:='60000000-0000-4000-8000-000000000011';
  unit constant uuid:='60000000-0000-4000-8000-000000000022';
  reviewed record; item record; question jsonb; current_version uuid; target_version uuid;
  target_lesson uuid; item_id uuid; item_version uuid; question_id uuid; question_version uuid; lesson_number int:=0;
begin
  if not exists(select 1 from mirona_v2.environment where singleton and name='local')
    or not exists(select 1 from mirona_v2.organizations where id=school and slug='mirona-local-test')
    then raise exception 'Seed the isolated local school before importing review content'; end if;
  perform 1 from mirona_v2.organizations where id=school for update;
  for reviewed in select value as entry from jsonb_array_elements(current_setting('mirona.local_review_import')::jsonb)
  loop
    lesson_number:=lesson_number+1;
    target_version:=(reviewed.entry->>'id')::uuid;
    select p.lesson_id,l.live_version_id into target_lesson,current_version from mirona_v2.lesson_placements p
      join mirona_v2.lessons l on l.org_id=p.org_id and l.id=p.lesson_id
      where p.org_id=school and p.unit_id=unit and p.slug=reviewed.entry->>'slug';
    if current_version=target_version then continue; end if;
    if target_lesson is null then
      insert into mirona_v2.lessons(org_id) values(school) returning id into target_lesson;
      insert into mirona_v2.lesson_placements values(school,unit,reviewed.entry->>'slug',target_lesson,lesson_number);
    elsif current_version is not null and not exists(select 1 from mirona_v2.lesson_versions v where v.org_id=school and v.id=current_version
      and (v.summary='Synthetic local test lesson' or exists(select 1 from mirona_v2.local_review_versions r where r.org_id=school and r.version_id=v.id))) then
      raise exception 'Existing local lesson is outside the review import';
    end if;
    if exists(select 1 from mirona_v2.lesson_versions where org_id=school and id=target_version)
      then raise exception 'This version already exists. Update the source version before importing again'; end if;
    update mirona_v2.lesson_versions set status='archived' where org_id=school and id=current_version;
    if current_version is not null then
      insert into mirona_v2.lesson_publications(org_id,lesson_version_id,action,actor_id)
        values(school,current_version,'superseded',editor);
    end if;
    insert into mirona_v2.lesson_versions(org_id,id,lesson_id,version,status,title,summary,created_by,payload)
      select school,target_version,target_lesson,coalesce(max(v.version),0)+1,'published',reviewed.entry->>'title',
        reviewed.entry->>'summary',editor,jsonb_build_object('scope','local-review','source',reviewed.entry->>'source')
      from mirona_v2.lesson_versions v where v.org_id=school and v.lesson_id=target_lesson;
    update mirona_v2.lessons set live_version_id=target_version where org_id=school and id=target_lesson;
    insert into mirona_v2.lesson_publications(org_id,lesson_version_id,action,actor_id)
      values(school,target_version,'published',editor);
    insert into mirona_v2.beta_reviewed_lessons(org_id,version_id,lesson_number,approved_by,student_release)
      values(school,target_version,lesson_number,editor,true);
    insert into mirona_v2.local_review_versions values(school,target_version,reviewed.entry->>'source');
    insert into mirona_v2.activities(org_id,lesson_version_id,activity_key,registry_key,display_order)
      values(school,target_version,'local-assigned-practice','local-choice-practice',1);
    for item in select value as entry,ordinality n from jsonb_array_elements(reviewed.entry->'reading') with ordinality
    loop
      insert into mirona_v2.learning_items(org_id,kind,locale,stable_key)
        values(school,'vocabulary','en-US',target_version||':reading:'||item.n) returning id into item_id;
      insert into mirona_v2.learning_item_versions(org_id,item_id,version,status,content)
        values(school,item_id,1,'published',item.entry||jsonb_build_object('order',item.n))
        returning id into item_version;
      insert into mirona_v2.lesson_learning_items values(school,target_version,item_version);
    end loop;
    for question in select value from jsonb_array_elements(reviewed.entry->'questions')
    loop
      insert into mirona_v2.questions(org_id,external_key)
        values(school,target_version||':'||(question->>'key')) returning id into question_id;
      insert into mirona_v2.question_versions(org_id,question_id,version,status,registry_key,skill_key,difficulty,payload)
        values(school,question_id,1,'published',question->>'type',question->>'skill','practice',question->'fields')
        returning id into question_version;
      insert into mirona_v2.lesson_questions values(school,target_version,question_version);
      insert into mirona_v2.beta_reviewed_exercises values(school,target_version,question->>'type') on conflict do nothing;
    end loop;
  end loop;
end $$;
commit;

