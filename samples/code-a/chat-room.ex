defmodule ChatRoom do
  @moduledoc """
  A room that remembers the last things said in it.
  """
  use GenServer

  @limit 50

  def start_link(name), do: GenServer.start_link(__MODULE__, [], name: name)
  def say(room, who, words), do: GenServer.cast(room, {:say, who, words})
  def history(room), do: GenServer.call(room, :history)

  @impl true
  def init(messages), do: {:ok, messages}

  @impl true
  def handle_cast({:say, who, words}, messages) do
    message = %{who: who, words: String.trim(words), at: DateTime.utc_now()}
    {:noreply, Enum.take([message | messages], @limit)}
  end

  @impl true
  def handle_call(:history, _from, messages) do
    lines =
      messages
      |> Enum.reverse()
      |> Enum.map(fn %{who: who, words: words, at: at} ->
        "#{Calendar.strftime(at, "%H:%M")} #{who}: #{words}"
      end)

    {:reply, lines, messages}
  end
end
