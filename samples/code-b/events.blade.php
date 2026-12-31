@extends('layouts.app')

@section('title', __('Events'))

@section('content')
    <h1>{{ __('Coming up') }}</h1>

    @forelse ($events as $event)
        <x-card :title="$event->name" @class(['card', 'card--full' => $event->isFull()])>
            <time datetime="{{ $event->starts_at->toIso8601String() }}">
                {{ $event->starts_at->translatedFormat('l j F, H:i') }}
            </time>
            <p>{!! nl2br(e($event->description)) !!}</p>

            @can('join', $event)
                <form method="POST" action="{{ route('events.join', $event) }}">
                    @csrf
                    <button>{{ __('Join') }}</button>
                </form>
            @else
                <p>{{ __('This one is full.') }}</p>
            @endcan
        </x-card>
        {{-- Every third card gets room to breathe --}}
        @if ($loop->iteration % 3 === 0) <hr> @endif
    @empty
        <p>{{ __('Nothing planned yet.') }}</p>
    @endforelse

    {{ $events->links() }}
@endsection
