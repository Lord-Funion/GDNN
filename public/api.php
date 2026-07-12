<?php
declare(strict_types=1);

const MAX_POST_BYTES = 33554432;

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$root = is_file(dirname(__DIR__) . DIRECTORY_SEPARATOR . 'server.py') ? dirname(__DIR__) : __DIR__;
$logs = $root . DIRECTORY_SEPARATOR . 'logs';
$requestPath = (string)(parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) ?? '');
$logUrlPrefix = str_contains($requestPath, '/public/') ? '../logs/' : 'logs/';
if (!is_dir($logs) && !mkdir($logs, 0755, true) && !is_dir($logs)) {
    respond(['ok' => false, 'error' => 'Could not create logs directory'], 500);
}

$action = $_GET['action'] ?? '';
if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'logs') {
    $items = [];
    foreach (glob($logs . DIRECTORY_SEPARATOR . '*.jsonl') ?: [] as $path) {
        $items[] = [
            'name' => basename($path),
            'url' => $logUrlPrefix . rawurlencode(basename($path)),
            'size' => filesize($path),
            'modified' => filemtime($path),
        ];
    }
    usort($items, fn(array $a, array $b): int => $b['modified'] <=> $a['modified']);
    respond(['ok' => true, 'logs' => $items]);
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    respond(['ok' => false, 'error' => 'Method not allowed'], 405);
}

$length = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
if ($length > MAX_POST_BYTES) {
    respond(['ok' => false, 'error' => 'Request too large'], 413);
}
$payload = json_decode((string)file_get_contents('php://input'), true);
if (!is_array($payload)) {
    respond(['ok' => false, 'error' => 'Invalid JSON'], 400);
}

if ($action === 'start') {
    $sessionId = bin2hex(random_bytes(6));
    $duration = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($payload['durationLabel'] ?? '0h0m')) ?: '0h0m';
    $name = 'training_' . date('Ymd_His') . '_' . $duration . '_' . $sessionId . '.jsonl';
    $header = [
        'type' => 'session_start', 'serverTime' => microtime(true), 'sessionId' => $sessionId,
        'logVersion' => 1, 'durationLabel' => $duration, 'durationMs' => $payload['durationMs'] ?? null,
        'seed' => $payload['seed'] ?? null, 'population' => $payload['population'] ?? null,
        'settings' => $payload['settings'] ?? new stdClass(), 'network' => $payload['network'] ?? new stdClass(),
    ];
    if (file_put_contents($logs . DIRECTORY_SEPARATOR . $name, line($header), LOCK_EX) === false) {
        respond(['ok' => false, 'error' => 'Could not start log'], 500);
    }
    respond(['ok' => true, 'sessionId' => $sessionId, 'logFile' => $name, 'logFileName' => $name, 'url' => $logUrlPrefix . rawurlencode($name)]);
}

$sessionId = preg_replace('/[^a-f0-9]/', '', (string)($payload['sessionId'] ?? ''));
$matches = $sessionId ? (glob($logs . DIRECTORY_SEPARATOR . '*_' . $sessionId . '.jsonl') ?: []) : [];
if (count($matches) !== 1) {
    respond(['ok' => false, 'error' => 'Unknown session'], 404);
}
$path = $matches[0];

if ($action === 'log') {
    $events = $payload['events'] ?? null;
    if (!is_array($events)) {
        respond(['ok' => false, 'error' => 'events[] required'], 400);
    }
    $lines = '';
    foreach ($events as $event) {
        if (!is_array($event)) continue;
        $event['sessionId'] ??= $sessionId;
        $event['serverTime'] ??= microtime(true);
        $lines .= line($event);
    }
    if ($lines !== '' && file_put_contents($path, $lines, FILE_APPEND | LOCK_EX) === false) {
        respond(['ok' => false, 'error' => 'Could not append log'], 500);
    }
    respond(['ok' => true, 'written' => count($events)]);
}

if ($action === 'finish') {
    $footer = [
        'type' => 'session_closed', 'serverTime' => microtime(true), 'sessionId' => $sessionId,
        'reason' => $payload['reason'] ?? 'finished', 'summary' => $payload['summary'] ?? new stdClass(),
    ];
    file_put_contents($path, line($footer), FILE_APPEND | LOCK_EX);
    respond(['ok' => true]);
}

respond(['ok' => false, 'error' => 'Unknown endpoint'], 404);

function line(array $value): string {
    return json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";
}

function respond(array $value, int $status = 200): never {
    http_response_code($status);
    echo json_encode($value, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}
