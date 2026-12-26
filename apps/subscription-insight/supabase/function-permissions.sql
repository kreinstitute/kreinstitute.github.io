-- KREI 내부 함수 실행 권한 차단
-- 아래 함수는 데이터베이스 트리거만 사용합니다. 외부 API에서 직접 부를 수 없게 막습니다.
-- 트리거 실행에는 영향이 없으며, 다시 실행해도 안전합니다.

revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;
revoke execute on function public.krei_handle_new_user() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
