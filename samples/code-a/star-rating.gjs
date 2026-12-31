import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import { fn } from '@ember/helper';

const isFull = (star, rating) => star <= rating;

export default class StarRating extends Component {
  stars = [1, 2, 3, 4, 5];
  @tracked rating = this.args.initial ?? 0;

  rate = (star) => {
    this.rating = star;
    this.args.onRate?.(star);
  };

  <template>
    <div class="stars" role="radiogroup" ...attributes>
      {{#each this.stars as |star|}}
        <button type="button" {{on "click" (fn this.rate star)}}>
          {{if (isFull star this.rating) "★" "☆"}}
        </button>
      {{/each}}
    </div>
  </template>

  <style>
    .stars button { border: 0; font-size: 2rem; }
  </style>
}
