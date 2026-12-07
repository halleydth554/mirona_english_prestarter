param([string]$PostgresBin = 'C:\Program Files\PostgreSQL\17\bin')
$ErrorActionPreference = 'Stop'
$mironaRepo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
$mironaScratch = Join-Path $mironaRepo ('.local/sql-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $mironaScratch | Out-Null
$mironaData = Join-Path $mironaScratch 'data'
$mironaDump = Join-Path $mironaScratch 'check.dump'
$mironaListener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$mironaListener.Start()
$mironaPort = $mironaListener.LocalEndpoint.Port
$mironaListener.Stop()
$mironaEndpoint = @('-h','127.0.0.1','-p',"$mironaPort",'-U','mirona_check')

function Run-MironaPg($MironaProgram, [string[]]$MironaArguments) {
  & (Join-Path $PostgresBin ($MironaProgram + '.exe')) @MironaArguments
  if ($LASTEXITCODE -ne 0) { throw "$MironaProgram returned $LASTEXITCODE." }
}
Run-MironaPg 'initdb' @('-D',$mironaData,'-A','trust','-U','mirona_check','--no-locale','-E','UTF8')
$mironaProcess = Start-Process -FilePath (Join-Path $PostgresBin 'postgres.exe') -WindowStyle Hidden -PassThru -ArgumentList @('-D', ('"' + $mironaData + '"'), '-h','127.0.0.1','-p',"$mironaPort")
try {
  $mironaReady = $false
  for ($mironaTry = 0; $mironaTry -lt 20; $mironaTry++) {
    & (Join-Path $PostgresBin 'pg_isready.exe') -q -h 127.0.0.1 -p $mironaPort
    if ($LASTEXITCODE -eq 0) { $mironaReady = $true; break }
    if ($mironaProcess.HasExited) { break }
    Start-Sleep -Milliseconds 200
  }
  if (!$mironaReady) { throw 'The isolated cluster did not start.' }
  $mironaFiles = @(
    (Join-Path $PSScriptRoot 'postgres-compat.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261202000100_foundation.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261202000200_identity_and_rls.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261202000300_authorized_workflows.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261202000400_storage_and_verified_learning.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261203000600_beta_readiness.sql'),
    (Join-Path $PSScriptRoot 'beta-policies.sql'),
    (Join-Path $PSScriptRoot 'policies.sql')
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261204000100_student_portal.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261204000200_local_review_practice.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261204000300_student_device_four_months.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261204000400_video_assignments.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261204000500_video_consent_history.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261204000600_trusted_device_only.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261205000100_admin_class_management.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261205000200_teacher_class_assignments.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261205000300_published_explore_layout.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261205000400_assignment_question_bank.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261205000500_local_assignment_question_playback.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261205000600_local_assignment_bank_selection.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261205000700_republish_archived_lesson.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261205000800_republish_release_history.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261205000900_hosted_assignment_bank_drafts.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261206000100_released_question_bank.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261206000200_video_admin_setup_status.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261206000300_hosted_assignment_playback.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261206000400_video_assignment_readiness.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261206000500_assignment_attempt_limits.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261206000600_remove_learner_from_class.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261206000700_class_curriculum.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261206000800_verified_choice_class_scope.sql'),
    (Join-Path $mironaRepo 'backend/supabase/migrations/20261206000900_republish_hosted_assignment_lessons.sql'),
    (Join-Path $PSScriptRoot 'assignment-question-bank.sql'),
    (Join-Path $PSScriptRoot 'admin-class-management.sql'),
    (Join-Path $PSScriptRoot 'student-portal.sql'),
    (Join-Path $PSScriptRoot 'video-policies.sql')
  )
  foreach ($mironaFile in $mironaFiles) {
    Run-MironaPg 'psql' ($mironaEndpoint + @('-X','-q','-d','postgres','-v','ON_ERROR_STOP=1','-f',$mironaFile))
  }
  Run-MironaPg 'psql' ($mironaEndpoint + @('-X','-q','-d','postgres','-v','ON_ERROR_STOP=1','-c',"insert into mirona_v2.organizations(slug,name) values ('restore-check','Synthetic restore')"))
  Run-MironaPg 'pg_dump' ($mironaEndpoint + @('-d','postgres','-Fc','-f',$mironaDump))
  Run-MironaPg 'createdb' ($mironaEndpoint + @('mirona_restore'))
  Run-MironaPg 'pg_restore' ($mironaEndpoint + @('-d','mirona_restore','--exit-on-error',$mironaDump))
  $mironaRestored = Run-MironaPg 'psql' ($mironaEndpoint + @('-X','-tA','-d','mirona_restore','-v','ON_ERROR_STOP=1','-c',"select count(*) from mirona_v2.organizations where slug='restore-check'"))
  if ($mironaRestored -ne '1') { throw 'Synthetic restore row is missing.' }
  Run-MironaPg 'psql' ($mironaEndpoint + @('-X','-q','-d','mirona_restore','-v','ON_ERROR_STOP=1','-f',(Join-Path $PSScriptRoot 'student-portal.sql')))
  $mironaRosterOrg = '00000000-0000-4000-8000-000000000061'
  $mironaRosterArgs = $mironaEndpoint + @('-X','-q','-d','mirona_restore','-v','ON_ERROR_STOP=1')
  Run-MironaPg 'psql' ($mironaRosterArgs + @('-c',"insert into mirona_v2.environment(name) values('local'); insert into mirona_v2.organizations(id,slug,name) values('$mironaRosterOrg','roster-check','Synthetic roster')"))
  $mironaSeedArgs = $mironaRosterArgs + @('-v',"beta_org=$mironaRosterOrg",'-v','expected_environment=local','-f',(Join-Path $PSScriptRoot '../local/provision-beta-roster.sql'))
  Run-MironaPg 'psql' $mironaSeedArgs
  Run-MironaPg 'psql' ($mironaRosterArgs + @('-c',"update mirona_v2.profiles p set display_name='Edited fixture' from mirona_v2.beta_student_details d where p.org_id=d.org_id and p.id=d.student_id and d.student_code='G101-01'"))
  Run-MironaPg 'psql' $mironaSeedArgs
  Run-MironaPg 'psql' ($mironaRosterArgs + @('-c','do $$ begin if (select count(*) from mirona_v2.beta_student_details)<>7 or (select count(*) from mirona_v2.profiles where display_name=''Edited fixture'')<>1 then raise exception ''Provisioning is not idempotent''; end if; end $$'))
  Write-Output 'PASS: PostgreSQL migrations, RLS/RPC boundary assertions, backup/restore and repeated assertions.'
} finally {
  if (!$mironaProcess.HasExited) {
    & (Join-Path $PostgresBin 'pg_ctl.exe') -D $mironaData -m fast -w -t 6 stop
    if ($LASTEXITCODE -ne 0 -and !$mironaProcess.HasExited) { Stop-Process -Id $mironaProcess.Id -ErrorAction SilentlyContinue }
  }
}
