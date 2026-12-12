import { render } from 'preact';
import { boot } from './app/actions';
import { App } from './ui/App';
import './ui/styles.css';

boot();
render(<App />, document.getElementById('app')!);
