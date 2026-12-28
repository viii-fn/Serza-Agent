namespace SerzaAgent.Services;

/// <summary>
/// Tracks where a tool invocation originated ("mcp" for Claude over MCP, "ui-test" for
/// dashboard Test-as-Claude runs) using an AsyncLocal so activity log entries are tagged
/// accurately even across async awaits, without changing tool method signatures.
/// </summary>
public static class McpCallContext
{
    private static readonly AsyncLocal<string?> CurrentSource = new();

    public static string Source
    {
        get => CurrentSource.Value ?? "mcp";
        set => CurrentSource.Value = value;
    }

    public static async Task<T> RunWithSourceAsync<T>(string source, Func<Task<T>> action)
    {
        var previous = CurrentSource.Value;
        CurrentSource.Value = source;
        try
        {
            return await action();
        }
        finally
        {
            CurrentSource.Value = previous;
        }
    }
}
