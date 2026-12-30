<?php
/* Pure-function tests for the PHP API (no database needed): php tests/php-api.test.php */
define('TUROBOOK', true);
require __DIR__ . '/../api/lib/core.php';
require __DIR__ . '/../api/lib/stripe.php';
$n = 0;
function t(string $name, callable $fn) { global $n; $fn(); $n++; echo "ok - $name\n"; }
function eq($a, $b, $msg = '') { if ($a !== $b) { fwrite(STDERR, "FAIL $msg\n" . var_export($a, true) . "\n!==\n" . var_export($b, true) . "\n"); exit(1); } }

t('password rules match the browser', function () {
    eq(password_problem('short1'), 'Use at least 8 characters.'); eq(password_problem('allletters') !== null, true); eq(password_problem('12345678') !== null, true);
    eq(password_problem(str_repeat('a1', 40)), 'Use 72 characters or fewer.'); eq(password_problem('Abbey2026'), null);
});
t('email validation', function () { eq(valid_email('a@b.co'), true); foreach (['', 'a', 'a@b', '@b.co', 'a b@c.de'] as $e) eq(valid_email($e), false, $e); });
t('uuid v4 shape', function () { eq((bool)preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/', uuid()), true); });
t('Stripe signature: valid, wrong secret, tampered body, stale', function () {
    $body = '{"id":"evt_1"}'; $t = 1800000000; $sig = hash_hmac('sha256', "$t.$body", 'whsec_abc');
    eq(verify_stripe_signature($body, "t=$t,v1=$sig", 'whsec_abc', $t), true);
    eq(verify_stripe_signature($body, "t=$t,v1=bogus,v1=$sig", 'whsec_abc', $t + 10), true, 'any v1 may match');
    eq(verify_stripe_signature($body, "t=$t,v1=$sig", 'whsec_other', $t), false);
    eq(verify_stripe_signature($body . ' ', "t=$t,v1=$sig", 'whsec_abc', $t), false);
    eq(verify_stripe_signature($body, "t=$t,v1=$sig", 'whsec_abc', $t + 301), false);
    eq(verify_stripe_signature($body, '', 'whsec_abc', $t), false); eq(verify_stripe_signature($body, "v1=$sig", 'whsec_abc', $t), false);
});
t('subscription_args reads FinAcctBook prices and ignores others', function () {
    $sub = ['id' => 'sub_1', 'customer' => 'cus_1', 'status' => 'trialing', 'trial_end' => 1800000000, 'cancel_at_period_end' => true,
        'metadata' => ['owner' => '0e4b5c1a-1111-4222-8333-444455556666'], 'items' => ['data' => [['current_period_end' => 1800000000, 'price' => ['lookup_key' => 'turobook_payroll_yearly']]]]];
    $a = subscription_args($sub, 1799990000);
    eq([$a['owner'], $a['plan'], $a['interval'], $a['status'], $a['cancel'], $a['trial_end'], $a['event_at']], ['0e4b5c1a-1111-4222-8333-444455556666', 'payroll', 'yearly', 'trialing', 1, '2027-01-15 08:00:00', '2027-01-15 05:13:20']);
    $sub['items']['data'][0]['price']['lookup_key'] = 'someone_else'; eq(subscription_args($sub, 1), null);
    $sub['items']['data'][0]['price']['lookup_key'] = 'turobook_accounting_monthly'; $sub['metadata']['owner'] = 'not-a-uuid'; eq(subscription_args($sub, 1)['owner'], null);
});
t('price_defs: monthly and discounted yearly, in cents; rejects bad input', function () {
    $d = price_defs([['id' => 'accounting', 'name' => 'Accounting', 'price' => 19], ['id' => 'payroll', 'name' => 'Accounting + Payroll', 'price' => 39]], 0.2);
    eq(array_map(fn($x) => [$x['lookup'], $x['cents']], $d), [['turobook_accounting_monthly', 1900], ['turobook_accounting_yearly', 18200], ['turobook_payroll_monthly', 3900], ['turobook_payroll_yearly', 37400]]);
    foreach ([[[]], [[['id' => 'gold', 'name' => 'X', 'price' => 5]]], [[['id' => 'accounting', 'name' => 'X', 'price' => 0]]]] as [$plans]) {
        $threw = false; try { price_defs($plans, 0); } catch (InvalidArgumentException $e) { $threw = true; } eq($threw, true);
    }
    $threw = false; try { price_defs([['id' => 'accounting', 'name' => 'X', 'price' => 5]], 1.5); } catch (InvalidArgumentException $e) { $threw = true; } eq($threw, true);
});
t('lookup keys', function () { eq(parse_lookup_key('turobook_accounting_yearly'), ['plan' => 'accounting', 'interval' => 'yearly']); eq(parse_lookup_key('turobook_gold_monthly'), null); });
echo "$n php api tests passed\n";
