import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, type ParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { SearchFacade } from '../../../application/facades/search-facade';
import { SearchContentComponent } from './search-content.component';

jest.mock('../../../application/facades/search-facade', () => ({
  SearchFacade: class MockSearchFacade {},
}));

describe('SearchContentComponent query parameter', () => {
  function create(params: Record<string, string>) {
    const queryParamMap = new BehaviorSubject<ParamMap>(convertToParamMap(params));
    const search = { setQuery: jest.fn(), ensureIndex: jest.fn().mockResolvedValue(undefined) };

    TestBed.configureTestingModule({
      imports: [SearchContentComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { queryParamMap } },
        { provide: SearchFacade, useValue: search },
      ],
    }).overrideComponent(SearchContentComponent, { set: { template: '' } });

    const fixture = TestBed.createComponent(SearchContentComponent);
    fixture.detectChanges();

    return { fixture, queryParamMap, search };
  }

  it('follows the query parameter until the component is destroyed', () => {
    const { fixture, queryParamMap, search } = create({ q: 'test' });
    queryParamMap.next(convertToParamMap({ q: 'other' }));

    fixture.destroy();
    queryParamMap.next(convertToParamMap({ q: 'late' }));

    expect(search.setQuery.mock.calls).toEqual([['test'], ['other']]);
  });

  it('does not erase what is being typed when the url has no query', () => {
    const { search } = create({});

    expect(search.setQuery).not.toHaveBeenCalled();
  });
});
