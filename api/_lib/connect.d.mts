export function connect(url: string): Promise<{
  query(text: string, params?: unknown[]): Promise<any[]>;
  end(): Promise<void>;
}>;
