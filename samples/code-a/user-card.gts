import type { TOC } from '@ember/component/template-only';

interface User {
  name: string;
  avatar: string;
  online?: boolean;
}

interface Signature {
  Element: HTMLElement;
  Args: { user: User };
  Blocks: { default: [] };
}

const initials = (name: string): string =>
  name.split(' ').map((part) => part[0]).join('');

export const UserCard: TOC<Signature> = <template>
  <article class="card" ...attributes>
    <img src={{@user.avatar}} alt={{initials @user.name}} />
    <h2>{{@user.name}}</h2>
    {{#if @user.online}}
      <span class="dot">here now</span>
    {{/if}}
    {{yield}}
  </article>
</template>;
