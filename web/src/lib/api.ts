import type {
  ApiErrorBody,
  EventSummary,
  LoginResponse,
  OrderResponse,
  Seat,
} from "@/types/api";

export class ApiError extends Error {
  readonly status: number;
  readonly details?: string[];

  constructor(status: number, message: string, details?: string[]) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

function getServerApiBase(): string {
  return process.env.API_URL ?? "http://localhost:3000";
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === "object" &&
    value !== null &&
    "message" in value &&
    typeof (value as { message: unknown }).message === "string"
  );
}

async function parseError(response: Response): Promise<ApiError> {
  try {
    const data: unknown = await response.json();
    if (isApiErrorBody(data)) {
      return new ApiError(response.status, data.message, data.details);
    }
  } catch {
    // Response was not JSON; fall back to status text.
  }
  const fallback = response.statusText || `Request failed (${response.status})`;
  return new ApiError(response.status, fallback);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
  });
  if (!response.ok) {
    throw await parseError(response);
  }
  return (await response.json()) as T;
}

export function getEvents(): Promise<EventSummary[]> {
  return requestJson<EventSummary[]>(`${getServerApiBase()}/events`);
}

export function getEvent(id: string): Promise<EventSummary> {
  return requestJson<EventSummary>(
    `${getServerApiBase()}/events/${encodeURIComponent(id)}`,
  );
}

export function getSeats(eventId: string): Promise<Seat[]> {
  return requestJson<Seat[]>(
    `${getServerApiBase()}/events/${encodeURIComponent(eventId)}/seats`,
  );
}

export function login(email: string, password: string): Promise<LoginResponse> {
  return requestJson<LoginResponse>("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

export function createOrder(
  accessToken: string,
  seatIds: string[],
  idempotencyKey: string,
): Promise<OrderResponse> {
  return requestJson<OrderResponse>("/api/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ seatIds }),
  });
}

export function payOrder(
  accessToken: string,
  orderId: string,
): Promise<OrderResponse> {
  return requestJson<OrderResponse>(
    `/api/orders/${encodeURIComponent(orderId)}/pay`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );
}

export function cancelOrder(
  accessToken: string,
  orderId: string,
): Promise<OrderResponse> {
  return requestJson<OrderResponse>(
    `/api/orders/${encodeURIComponent(orderId)}/cancel`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );
}
