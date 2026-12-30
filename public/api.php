<?php
declare(strict_types=1);

const MAX_POST_BYTES = 33554432;
const MAX_REMOTE_BYTES = 33554432;
const DATASET_NAME = 'yusp48/geometry-dash-levels';
const DATASET_BASE = 'https://datasets-server.huggingface.co';
const OFFICIAL_LEVEL_URL = 'https://www.boomlings.com/database/downloadGJLevel22.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$root = is_file(dirname(__DIR__) . DIRECTORY_SEPARATOR . 'server.py') ? dirname(__DIR__) : __DIR__;
$logs = $root . DIRECTORY_SEPARATOR . 'logs';
$levelCache = $root . DIRECTORY_SEPARATOR . 'level-cache';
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

if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'level') {
    $rawId = (string)($_GET['id'] ?? '');
    if (!ctype_digit($rawId) || (int)$rawId <= 0 || (int)$rawId > 999999999) {
        respond(['ok' => false, 'error' => 'Enter a valid Geometry Dash level ID.'], 400);
    }
    try {
        respond(['ok' => true, 'level' => getLevel((int)$rawId, $levelCache)]);
    } catch (RuntimeException $error) {
        respond(['ok' => false, 'error' => $error->getMessage()], 404);
    }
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
        'logVersion' => 2, 'durationLabel' => $duration, 'durationMs' => $payload['durationMs'] ?? null,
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

function validLayout(?array $level, int $id): bool {
    if (($level['id'] ?? null) !== $id) return false;
    $data = $level['encodedLevel'] ?? null;
    if (!is_string($data) || $data === '' || strlen($data) > MAX_REMOTE_BYTES) return false;
    if (!str_contains($data, ',')) {
        $bytes = base64_decode(strtr(trim($data), '-_', '+/'), true);
        if ($bytes === false || !function_exists('zlib_decode')) return false;
        $data = @zlib_decode($bytes, 67108864);
        if ($data === false) return false;
    }
    foreach (array_slice(explode(';', $data, 25), 0, 24) as $row) {
        $tokens = explode(',', trim($row));
        $keys = [];
        for ($i = 0; $i + 1 < count($tokens); $i += 2) $keys[$tokens[$i]] = true;
        if (isset($keys[1], $keys[2], $keys[3])) return true;
    }
    return false;
}

function getLevel(int $levelId, string $cacheDirectory): array {
    $cachePath = $cacheDirectory . DIRECTORY_SEPARATOR . $levelId . '.json';
    $stale = null;
    if (is_file($cachePath) && filesize($cachePath) <= MAX_REMOTE_BYTES + 4096) {
        $cached = json_decode((string)@file_get_contents($cachePath), true);
        if (is_array($cached) && validLayout($cached, $levelId)) {
            $cached['cached'] = true;
            if (time() - filemtime($cachePath) < 21600) return $cached;
            $stale = $cached;
        }
    }

    foreach (['fetchOfficialLevel', 'fetchDatasetLevel', 'fetchPreviewLevel'] as $fetcher) {
        try {
            $level = $fetcher($levelId);
            if (!validLayout($level, $levelId)) continue;
        } catch (RuntimeException | TypeError $error) {
            continue;
        }
        if (is_dir($cacheDirectory) || @mkdir($cacheDirectory, 0755, true)) {
            $temp = @tempnam($cacheDirectory, 'layout');
            if ($temp !== false) {
                $body = json_encode($level, JSON_UNESCAPED_SLASHES);
                if ($body === false || @file_put_contents($temp, $body) !== strlen($body)
                    || !@rename($temp, $cachePath)) @unlink($temp);
            }
        }
        return $level;
    }
    if ($stale) return $stale + ['stale' => true];
    throw new RuntimeException("No complete layout for {$levelId}. Check the ID or import a local file.");
}

function fetchPreviewLevel(int $levelId): ?array {
    $query = http_build_query(['dataset' => DATASET_NAME, 'config' => 'default', 'split' => 'train']);
    $payload = remoteJson(DATASET_BASE . '/first-rows?' . $query, 9);
    foreach (($payload['rows'] ?? []) as $item) {
        $row = $item['row'] ?? [];
        if ((int)($row['level_id'] ?? 0) !== $levelId) continue;
        if (in_array('level_string', $item['truncated_cells'] ?? [], true)) return null;
        return datasetRecord($row, 'Geometry Dash Level Dataset preview');
    }
    return null;
}

function fetchDatasetLevel(int $levelId): ?array {
    $query = http_build_query([
        'dataset' => DATASET_NAME,
        'config' => 'default',
        'split' => 'train',
        'where' => '"level_id"=' . $levelId,
        'offset' => 0,
        'length' => 1,
    ]);
    $url = DATASET_BASE . '/filter?' . $query;
    $payload = remoteJson($url, 15);
    $item = $payload['rows'][0] ?? null;
    if (!$item || in_array('level_string', $item['truncated_cells'] ?? [], true)) return null;
    return datasetRecord($item['row'] ?? [], 'Geometry Dash Level Dataset');
}

function fetchOfficialLevel(int $levelId): ?array {
    $body = http_build_query([
        'gameVersion' => 22,
        'binaryVersion' => 45,
        'gdw' => 0,
        'levelID' => $levelId,
        'inc' => 1,
        'extras' => 0,
        'secret' => 'Wmfd2893gb7',
    ]);
    $text = remoteRequest(OFFICIAL_LEVEL_URL, 12, $body);
    if (trim($text) === '-1') return null;
    if (str_starts_with(ltrim($text), '<')) {
        throw new RuntimeException('The official Geometry Dash server rejected the request.');
    }
    $values = explode(':', explode('#', $text, 2)[0]);
    $fields = [];
    for ($index = 0; $index + 1 < count($values); $index += 2) {
        $fields[$values[$index]] = $values[$index + 1];
    }
    $encoded = (string)($fields['4'] ?? '');
    if ($encoded === '') return null;
    return [
        'id' => (int)($fields['1'] ?? 0),
        'name' => (string)($fields['2'] ?? "Level {$levelId}"),
        'stars' => (int)($fields['18'] ?? 0),
        'likes' => (int)($fields['14'] ?? 0),
        'length' => (int)($fields['15'] ?? 0),
        'encodedLevel' => $encoded,
        'encoding' => 'gzip-base64',
        'source' => 'Official Geometry Dash server',
        'sourceUrl' => 'https://www.boomlings.com/database/',
    ];
}

function datasetRecord(array $row, string $source): array {
    $encoded = (string)($row['level_string'] ?? '');
    if ($encoded === '') throw new RuntimeException('The public dataset record has no level layout.');
    return [
        'id' => (int)($row['level_id'] ?? 0),
        'name' => (string)($row['level_name'] ?? 'Untitled'),
        'stars' => (int)($row['stars'] ?? 0),
        'likes' => (int)($row['likes'] ?? 0),
        'length' => (int)($row['length'] ?? $row['level_length'] ?? 0),
        'encodedLevel' => $encoded,
        'encoding' => 'gzip-base64',
        'source' => $source,
        'sourceUrl' => 'https://huggingface.co/datasets/yusp48/geometry-dash-levels',
    ];
}

function remoteJson(string $url, int $timeout): array {
    $decoded = json_decode(remoteRequest($url, $timeout), true);
    if (!is_array($decoded)) throw new RuntimeException('The level source returned invalid JSON.');
    if (!empty($decoded['error'])) throw new RuntimeException((string)$decoded['error']);
    return $decoded;
}

function remoteRequest(string $url, int $timeout, ?string $postBody = null): string {
    if (function_exists('curl_init')) {
        $handle = curl_init($url);
        curl_setopt_array($handle, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => min(10, $timeout),
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_USERAGENT => $postBody === null ? 'GDNN level importer/1.0' : '',
        ]);
        if ($postBody !== null) {
            curl_setopt($handle, CURLOPT_POST, true);
            curl_setopt($handle, CURLOPT_POSTFIELDS, $postBody);
            curl_setopt($handle, CURLOPT_HTTPHEADER, ['Content-Type: application/x-www-form-urlencoded']);
        }
        $body = curl_exec($handle);
        $status = (int)curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        $error = curl_error($handle);
        curl_close($handle);
        if (!is_string($body) || $status >= 400) {
            throw new RuntimeException($error ?: "The remote level source returned HTTP {$status}.");
        }
    } else {
        $options = ['timeout' => $timeout, 'ignore_errors' => true, 'header' => "User-Agent: GDNN level importer/1.0\r\n"];
        if ($postBody !== null) {
            $options['method'] = 'POST';
            $options['header'] = "Content-Type: application/x-www-form-urlencoded\r\nUser-Agent:\r\n";
            $options['content'] = $postBody;
        }
        $body = @file_get_contents($url, false, stream_context_create(['http' => $options]));
        if (!is_string($body)) throw new RuntimeException('The remote level source could not be reached.');
    }
    if (strlen($body) > MAX_REMOTE_BYTES) throw new RuntimeException('That level is too large to import safely.');
    return $body;
}

function respond(array $value, int $status = 200): never {
    http_response_code($status);
    echo json_encode($value, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}
