-- Review of #176 (#140): sessions from before the stricter amr rule may rest on two arbitrary methods (e.g. otp+sms)
-- counted as MFA. Nothing stored tells them apart, so all provider-MFA sessions end once; those people sign in again.
delete from session where mfa_oidc;
