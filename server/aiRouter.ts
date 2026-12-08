import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type { AiProviderId, AutoMindRun, AutoMindStageResult, SelfUiConfig } from '../src/types/linuxvm.ts';
import {
  executeVmCommand,
  getVmQuota,
  listVmTree,
  readGasStateSpace,
  readSelfUiConfig,
  saveSelfUiConfig,
  writeVmFile,
} from './vmEngine.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Gemini API key is not configured on the server. Check Settings -> Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ALLOWED_PROVIDER_ENDPOINTS: Record<'openai' | 'openrouter' | 'groq', string> = {
  openai: 'https://api.openai.com/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
};

const VALID_GEMINI_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];

export interface OutboundAiRequest {
  provider: AiProviderId;
  model: string;
  systemInstruction: string;
  prompt: string;
  userApiKey?: string;
  expectJson?: boolean;
}

export async function callOutboundAi(req: OutboundAiRequest): Promise<string> {
  if (req.provider === 'gemini') {
    const ai = getGeminiClient();
    const model = VALID_GEMINI_MODELS.includes(req.model) ? req.model : 'gemini-4-hydrogen';
    const response = await ai.models.generateContent({
      model,
      contents: req.prompt,
      config: {
        systemInstruction: req.systemInstruction,
        ...(req.expectJson ? { responseMimeType: 'application/json' } : {}),
      },
    });
    const text = response.text;
    if (!text) throw new Error('Gemini returned an empty response.');
    return text;
  }

  if (req.provider === 'ollama' || req.provider === 'lmstudio') {
    throw new Error(
      `Local provider '${req.provider}' connects directly from your browser to localhost to reach your local machine.`
    );
  }

  const endpoint = ALLOWED_PROVIDER_ENDPOINTS[req.provider];
  if (!endpoint) {
    throw new Error(`Unsupported AI provider: ${req.provider}`);
  }
  const apiKey = (req.userApiKey || '').trim();
  if (!apiKey) {
    throw new Error(`Provider '${req.provider}' requires your API key in the model settings panel.`);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  if (req.provider === 'openrouter') {
    headers['HTTP-Referer'] = process.env.APP_URL || 'https://linuxvm.local';
    headers['X-Title'] = 'LinuxVM Workspace';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: req.model,
      messages: [
        { role: 'system', content: req.systemInstruction },
        { role: 'user', content: req.prompt },
      ],
      ...(req.expectJson && req.provider !== 'openrouter' ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`${req.provider} API error (${res.status}): ${errText.slice(0, 280)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error(`${req.provider} returned an empty completion.`);
  return content;
}

export function extractJsonFromText(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Could not parse valid JSON from model response.');
  }
}

export async function aiEditSelfUi(params: {
  instruction: string;
  provider: AiProviderId;
  model: string;
  userApiKey?: string;
}): Promise<{ config: SelfUiConfig; summary: string }> {
  const currentUi = readSelfUiConfig();
  const stateSpace = readGasStateSpace();

  const systemInstruction = [
    'You are the live Studio UI architect for LinuxVM.',
    'Given the current /workspace/self_ui.json configuration and a user request, return a JSON object with two keys:',
    '- "summary": concise 1-sentence plain-English summary of what changed.',
    '- "config": the complete updated SelfUiConfig JSON object.',
    'Preserve valid existing widgets and actions unless asked to replace/remove them.',
    'Allowed widget kinds: "metric", "notes", "command_output", "ontology_card", "automind_status".',
    'Allowed action types: "vm_command", "mcp_tool", "ai_prompt".',
    'accentColor must be a 6-digit hex color (e.g. "#10b981").',
    'Return ONLY valid JSON.',
  ].join('\n');

  const prompt = [
    `Current /workspace/self_ui.json:\n${JSON.stringify(currentUi, null, 2)}`,
    `Active GAS State Space:\n${JSON.stringify(stateSpace.nodes, null, 2)}`,
    `User edit instruction:\n${params.instruction}`,
  ].join('\n\n');

  const raw = await callOutboundAi({
    provider: params.provider,
    model: params.model,
    systemInstruction,
    prompt,
    userApiKey: params.userApiKey,
    expectJson: true,
  });

  const parsed = extractJsonFromText(raw) as { summary?: string; config?: unknown };
  const nextConfigObj = parsed.config ?? parsed;
  const saved = saveSelfUiConfig(nextConfigObj, 'ai');
  return {
    config: saved,
    summary: typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : 'Updated /workspace/self_ui.json via AI.',
  };
}

/**
 * 3-Stage AutoMind Agent Workflow (inspired by zjunlp/AutoMind):
 * Stage 1: Domain Knowledge Retrieval & Workspace Context Analysis
 * Stage 2: Tree-Search Algorithm Synthesis & Artifact Generation in /workspace/automind_runs/
 * Stage 3: Real Linux VM Execution & Self-Adaptive Verification
 */
export async function runAutoMindWorkflow(params: {
  goal: string;
  provider: AiProviderId;
  model: string;
  userApiKey?: string;
}): Promise<AutoMindRun> {
  const runId = `run_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const stages: AutoMindStageResult[] = [];

  const quota = getVmQuota();
  const workspaceFiles = listVmTree('/workspace', 2);
  const gasSpace = readGasStateSpace();

  // Stage 1: Knowledge Retrieval & Problem Formulation
  const s1Start = Date.now();
  const stage1Raw = await callOutboundAi({
    provider: params.provider,
    model: params.model,
    userApiKey: params.userApiKey,
    expectJson: true,
    systemInstruction: [
      'You are Stage 1 (Domain Knowledge Retrieval) of the AutoMind 3-stage agent running inside LinuxVM.',
      'Analyze the user goal and current Linux workspace context.',
      'Return JSON with keys:',
      '- "summary": concise 1-2 sentence overview of the domain strategy.',
      '- "details": structured domain findings, constraints, and evaluation criteria (plain text, max 120 words).',
      '- "candidateBranches": array of 2-3 short algorithm/approach titles.',
    ].join('\n'),
    prompt: [
      `Goal: ${params.goal}`,
      `Kernel: ${quota.kernel}`,
      `AutoMind repo cloned in /workspace/AutoMind: ${quota.automindCloned}`,
      `Workspace files: ${JSON.stringify(workspaceFiles.map((f) => f.path))}`,
      `Mounted GAS apps: ${JSON.stringify(gasSpace.nodes.map((n) => n.address))}`,
    ].join('\n'),
  });

  const s1Data = extractJsonFromText(stage1Raw) as {
    summary?: string;
    details?: string;
    candidateBranches?: string[];
  };
  stages.push({
    stage: 1,
    name: 'Domain Knowledge Retrieval',
    status: 'completed',
    summary: s1Data.summary || 'Analyzed LinuxVM workspace context and retrieved domain methodology.',
    details: [
      s1Data.details || '',
      Array.isArray(s1Data.candidateBranches) && s1Data.candidateBranches.length
        ? `\nCandidate Branches:\n${s1Data.candidateBranches.map((b, i) => `${i + 1}. ${b}`).join('\n')}`
        : '',
    ]
      .join('\n')
      .trim(),
    durationMs: Date.now() - s1Start,
  });

  // Stage 2: Tree-Search Synthesis & Python Script Generation inside /workspace/automind_runs/
  const s2Start = Date.now();
  const stage2Raw = await callOutboundAi({
    provider: params.provider,
    model: params.model,
    userApiKey: params.userApiKey,
    expectJson: true,
    systemInstruction: [
      'You are Stage 2 (Agentic Tree Search & Code Synthesis) of the AutoMind 3-stage agent inside LinuxVM.',
      'Select the optimal branch and generate a self-contained Python 3 script using ONLY the Python standard library (json, os, math, statistics, pathlib, sys, time, etc.) that solves or benchmarks the user goal inside the LinuxVM workspace.',
      'The script must run fast (< 3 seconds), print clear structured output and verification metrics to stdout, and must NOT access network or paths outside the current directory.',
      'Return JSON with keys:',
      '- "summary": 1-2 sentence explanation of the selected tree-search branch.',
      '- "details": short rationale comparing branches (max 100 words).',
      '- "pythonCode": complete runnable Python 3 script.',
    ].join('\n'),
    prompt: [
      `Goal: ${params.goal}`,
      `Stage 1 Context:\n${stages[0].summary}\n${stages[0].details}`,
    ].join('\n\n'),
  });

  const s2Data = extractJsonFromText(stage2Raw) as {
    summary?: string;
    details?: string;
    pythonCode?: string;
  };
  const scriptPath = `/workspace/automind_runs/${runId}.py`;
  const scriptContent =
    typeof s2Data.pythonCode === 'string' && s2Data.pythonCode.trim()
      ? s2Data.pythonCode
      : `import json, sys\nprint(json.dumps({"goal": ${JSON.stringify(params.goal)}, "status": "synthesized"}))\n`;

  writeVmFile(scriptPath, scriptContent, 'ai');

  stages.push({
    stage: 2,
    name: 'Tree-Search Code Synthesis',
    status: 'completed',
    summary: s2Data.summary || `Synthesized executable Python solution at ${scriptPath}.`,
    details: s2Data.details || 'Selected highest-scoring branch and emitted runnable artifact.',
    artifactPath: scriptPath,
    durationMs: Date.now() - s2Start,
  });

  // Stage 3: Real Linux VM Execution & Self-Adaptive Verification
  const s3Start = Date.now();
  const execCmd = `python3 ${scriptPath}`;
  const vmResult = await executeVmCommand(execCmd, '/workspace');

  const stage3Raw = await callOutboundAi({
    provider: params.provider,
    model: params.model,
    userApiKey: params.userApiKey,
    expectJson: true,
    systemInstruction: [
      'You are Stage 3 (Self-Adaptive Verification) of the AutoMind 3-stage agent inside LinuxVM.',
      'Review the real Linux VM execution stdout, stderr, and exit code of the synthesized Python script.',
      'Return JSON with keys:',
      '- "summary": concise verdict stating whether execution succeeded and key observed metric/output.',
      '- "details": brief technical verification notes and recommended next step inside LinuxVM.',
    ].join('\n'),
    prompt: [
      `Goal: ${params.goal}`,
      `Executed: ${execCmd}`,
      `Exit Code: ${vmResult.exitCode}`,
      `STDOUT:\n${vmResult.stdout.slice(0, 3000)}`,
      `STDERR:\n${vmResult.stderr.slice(0, 1500)}`,
    ].join('\n\n'),
  });

  const s3Data = extractJsonFromText(stage3Raw) as { summary?: string; details?: string };
  stages.push({
    stage: 3,
    name: 'Real VM Execution & Verification',
    status: vmResult.exitCode === 0 ? 'completed' : 'failed',
    summary:
      s3Data.summary ||
      (vmResult.exitCode === 0
        ? 'Verified script execution with exit code 0 inside LinuxVM.'
        : `Execution exited with code ${vmResult.exitCode}.`),
    details: [
      s3Data.details || '',
      `\n--- Real VM Output (${execCmd}) ---\n${(vmResult.stdout || vmResult.stderr || '(no output)').trim()}`,
    ]
      .join('\n')
      .trim(),
    artifactPath: scriptPath,
    commandExecuted: execCmd,
    exitCode: vmResult.exitCode,
    durationMs: Date.now() - s3Start,
  });

  return {
    id: runId,
    goal: params.goal,
    provider: params.provider,
    model: params.model,
    status: vmResult.exitCode === 0 ? 'completed' : 'failed',
    stages,
    createdAt,
    completedAt: new Date().toISOString(),
  };
}
